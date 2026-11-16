import * as d from "./decimal";
import type { Decimal } from "./decimal";
import { currencyPlaces, formatFraction, formatMoney, formatNumber, formatOver, formatPercent, formatQuantity, formatScientific, setMarks } from "./format";
import { addDays, addMonths, compareCivil, dayNumber, dayOfYear, daysInMonth, easter, formatCivil, formatPattern, fromDayNumber, isoWeek, span, spanText, todayIn, weekday, type Civil } from "./dates";
import { lex, type Marks, type Token } from "./lexer";
import { currencyOf, type Snapshot } from "./currencies";
import { clockText, dateTimeJoin, instantOf, offsetAt, wallAt, zoneNamed, type Zone } from "./zones";
import type { Scope } from "./scope";
import { strip } from "./strip";
import { addCustomUnit, clearCustomUnits, customUnits, defaultCss, paceOf, perOf, powerOf, productOf, sameDims, unitNamed, useCustomUnits, type Css, type Unit } from "./units";

/** `written` keeps the notation a line wrote, such as `$2k`, for the answer. */
export type Value =
  /** `bare` marks a unit written without a number, as `meters` in `meters in 10 km`. */
  /** `radix` and `sci` say how the answer is written, as `255 in hex` is 0xff. */
  /**
   * `fraction` writes the number as a reduced fraction, `over` as a count of that denominator as
   * `nearest 16th` reads, and `odds` as that many in some number, as `5% is 1 in what` is 1/20.
   * `share` marks a number written as a division, which `of`, `on` and `off` take as a percent.
   */
  | {
      readonly kind: "number";
      readonly value: Decimal;
      readonly written: boolean;
      readonly unit?: Unit;
      readonly bare?: boolean;
      readonly parts?: readonly Part[];
      readonly radix?: 2 | 8 | 16;
      readonly sci?: true;
      readonly fraction?: true;
      readonly over?: number;
      readonly odds?: Decimal;
      readonly share?: true;
      /** A multiplier, written as 4x. */
      readonly times?: true;
    }
  /** `per` makes money a rate, as $99/week. */
  | { readonly kind: "money"; readonly amount: Decimal; readonly currency: string; readonly written: boolean; readonly per?: Unit; readonly rounded?: number }
  /** `ratio` is the fraction of one, so 10% holds 0.1. */
  | { readonly kind: "percent"; readonly ratio: Decimal; readonly written: boolean }
  | { readonly kind: "date"; readonly date: Civil; readonly written: boolean }
  /** The time between two dates, with `through` counting the last day too. */
  | { readonly kind: "span"; readonly from: Civil; readonly to: Civil; readonly inclusive: boolean; readonly written: boolean }
  /** An instant shown in `zone`; `read` is the date its clock was read on, so a conversion to another day says so. */
  | { readonly kind: "time"; readonly at: number; readonly zone: Zone; readonly read: Civil; readonly written: boolean }
  | { readonly kind: "duration"; readonly seconds: number; readonly written: boolean };

/** One amount of a stacked duration, as 3 years in `3 years 2 months`, kept so a date adds each in calendar order. */
export interface Part {
  readonly amount: Decimal;
  readonly unit: Unit;
}

/** `uses` lists the lines this one read through `prev` or by continuing, and `over` the lines a total read. */
export type LineResult =
  /** `asOf` is the date of the rates snapshot an answer converted with, which the answer shows on hover. */
  | { readonly kind: "answer"; readonly value: Value; readonly shown: string; readonly uses: readonly number[]; readonly asOf?: string }
  /** `rate` marks a rate line such as `EUR = 1.09 USD`, which is no amount, so totals and `prev` pass over it. */
  | { readonly kind: "assign"; readonly name: string; readonly value: Value; readonly shown: string; readonly rate?: true; readonly asOf?: string }
  | { readonly kind: "aggregate"; readonly op: "sum" | "average" | "subtotal"; readonly value: Value; readonly shown: string; readonly over: readonly number[]; readonly asOf?: string }
  /** `reason` is why a line Margin could read has no answer, as "no EUR rate". */
  | { readonly kind: "none"; readonly reason?: string };

/** A token, a value a name or `prev` stands for, or a place beside a time. */
type Read = Token | { readonly t: "value"; readonly value: Value } | { readonly t: "zone"; readonly zone: Zone };

export interface Env {
  readonly locale: string;
  readonly format: { readonly notation: boolean; readonly places?: number };
  /** The clock in milliseconds since 1970 and the Mac's time zone, now and here unless a test fixes them. */
  readonly now?: number;
  readonly zone?: string;
  /** The rates snapshot `make rates` bundles, used after the line's rates and the note's. */
  readonly rates?: Snapshot;
  /** The Mac's own number marks, which System Settings may set apart from the region's. */
  readonly marks?: Marks;
  /** The definitions note's text, whose variables, units and rates apply below the note's own. */
  readonly definitions?: string;
  /** Where random draws come from, from 0 up to 1, Math.random unless a test fixes them. */
  readonly random?: () => number;
}

/** A line Margin cannot read, which shows no answer. */
class Unreadable {
  // Not an Error, since the parser throws one to back off and try a shorter reading, and an Error
  // records a stack each time; that took 3 ms of a 500-line note's 14 ms.
  constructor(readonly reason: string) {}
}

/** A conversion between currencies with no rate, which answers "no EUR rate" so the user sees why. Not Unreadable, so no shorter reading of the line takes its place. */
class NoRate extends Error {}

/** Exchange rates as units of the second code per one of the first, keyed `EUR>USD`: the note's rate lines above, and the line's own `at` rate. */
let rates: ReadonlyMap<string, Decimal> = new Map();
let lineRates = new Map<string, Decimal>();
/** The snapshot's rates in the same keys, its date, and whether the line being read used it. */
let snapshot: ReadonlyMap<string, Decimal> | undefined;
let snapshotDate = "";
let usedSnapshot = false;

function rateIn(table: ReadonlyMap<string, Decimal>, from: string, to: string): Decimal | undefined {
  const direct = table.get(`${from}>${to}`);
  if (direct !== undefined) return direct;
  const inverse = table.get(`${to}>${from}`);
  return inverse === undefined ? undefined : exact(d.div(d.one, inverse));
}

/** A cross rate through a currency both have a rate to in `table`. */
function crossIn(table: ReadonlyMap<string, Decimal>, from: string, to: string): Decimal | undefined {
  for (const via of new Set([...table.keys()].flatMap((key) => key.split(">")))) {
    const first = rateIn(table, from, via);
    const second = rateIn(table, via, to);
    if (first !== undefined && second !== undefined) return d.mul(first, second);
  }
  return undefined;
}

/** Units of `to` per one `from`: the line's rate, the note's, a cross rate between those, and only then the snapshot. */
function rateOf(from: string, to: string): Decimal | undefined {
  const noted = new Map([...rates, ...lineRates]);
  const found = rateIn(lineRates, from, to) ?? rateIn(rates, from, to) ?? crossIn(noted, from, to);
  if (found !== undefined || snapshot === undefined) return found;
  const all = new Map([...snapshot, ...noted]);
  const late = rateIn(all, from, to) ?? crossIn(all, from, to);
  if (late !== undefined) usedSnapshot = true;
  return late;
}

/** The CSS sizes for the line being read, which `em = ` and `ppi = ` lines and `at 326 ppi` change. */
let css: Css = defaultCss;
/** Today where the Mac is, and the region dates are written for. */
let clock: { today: Civil; locale: string; now: number; zone: Zone } = { today: { y: 1970, m: 1, d: 1 }, locale: "en_US", now: 0, zone: { offset: 0 } };
/** The marks the region writes numbers with, which lines are read with too. */
let region: Marks = { group: ",", decimal: "." };

/** A region's group and decimal marks, from WebKit's own number format for it. */
function marksOf(locale: string): Marks {
  const parts = new Intl.NumberFormat(locale.replace("_", "-")).formatToParts(1234567.5);
  return { group: parts.find((part) => part.type === "group")?.value ?? ",", decimal: parts.find((part) => part.type === "decimal")?.value ?? "." };
}

const number = (value: Decimal, written = false): Value => ({ kind: "number", value, written });
function amountOf(value: Value): Decimal {
  if (value.kind === "number") return value.value;
  if (value.kind === "money") return value.amount;
  if (value.kind === "percent") return value.ratio;
  throw new Unreadable("a date has no amount");
}
function withAmount(like: Value, amount: Decimal): Value {
  if (like.kind === "money") return { ...like, amount };
  if (like.kind === "percent") return { ...like, ratio: amount };
  if (like.kind === "number") return { ...like, value: amount };
  throw new Unreadable("a date has no amount");
}
const dateValue = (date: Civil): Value => ({ kind: "date", date, written: false });
/** The span between two dates, earlier first, as Soulver reads `January 10 - February 5`. */
const spanValue = (a: Civil, b: Civil, inclusive = false): Value => (compareCivil(a, b) <= 0 ? { kind: "span", from: a, to: b, inclusive, written: false } : { kind: "span", from: b, to: a, inclusive, written: false });
const spanDays = (value: Extract<Value, { kind: "span" }>): number => dayNumber(value.to) - dayNumber(value.from) + (value.inclusive ? 1 : 0);
const percent = (ratio: Decimal): Value => ({ kind: "percent", ratio, written: false });
const unitOf = (value: Value): Unit | undefined => (value.kind === "number" ? value.unit : undefined);
const withUnit = (amount: Decimal, unit: Unit | undefined, written = false): Value => (unit === undefined ? number(amount, written) : { kind: "number", value: amount, written, unit });
const bareValue = (unit: Unit): Value => ({ kind: "number", value: d.one, written: false, unit, bare: true });
const isBare = (value: Value): boolean => value.kind === "number" && value.bare === true;
/** Money as a rate per `per`, or as a plain amount when `per` is undefined. */
/** Money in another currency at the rate the line or the note gives. */
function exchange(money: Extract<Value, { kind: "money" }>, to: string): Value {
  if (money.currency === to) return money;
  const rate = rateOf(money.currency, to);
  if (rate === undefined) throw new NoRate(`no ${money.currency} rate`);
  return { kind: "money", amount: d.mul(money.amount, rate), currency: to, written: money.written, ...(money.per === undefined ? {} : { per: money.per }) };
}

const moneyPer = (money: Extract<Value, { kind: "money" }>, amount: Decimal, per: Unit | undefined): Value =>
  per === undefined ? { kind: "money", amount, currency: money.currency, written: money.written } : { kind: "money", amount, currency: money.currency, written: money.written, per };
const written = (...values: Value[]) => values.some((value) => value.written);

function exact(value: Decimal | null): Decimal {
  if (value === null) throw new Unreadable("no value");
  return value;
}
const float = (f: (x: number) => number) => (x: Decimal) => exact(d.fromNumber(f(d.toNumber(x))));

/** Arithmetic on two values. Money stays money, and a scale either side wrote stays written. */
function combine(a: Value, b: Value, f: (x: Decimal, y: Decimal) => Decimal): Value {
  if (a.kind === "money" && b.kind === "money" && a.currency !== b.currency) throw new Unreadable("two currencies");
  const amount = f(amountOf(a), amountOf(b));
  const money = a.kind === "money" ? a : b.kind === "money" ? b : null;
  if (money === null) return number(amount, written(a, b));
  return { kind: "money", amount, currency: money.currency, written: written(a, b), ...(money.per === undefined ? {} : { per: money.per }) };
}

/** The amount in base units, such as meters, seconds or kelvin. */
const baseOf = (amount: Decimal, unit: Unit): Decimal => d.mul(d.add(amount, unit.offset ?? d.zero), unit.factor);
const fromBase = (base: Decimal, unit: Unit): Decimal => d.sub(exact(d.div(base, unit.factor)), unit.offset ?? d.zero);
/** Radians an hour of time turns, 15°, as Soulver's `12h 30m in degrees` counts it. */
const turn = exact(d.div(exact(d.parseDecimal("3.14159265358979323846264338327950288")), d.fromInt(43200n)));

/** A date with a duration added part by part in calendar order: years and months by the calendar, the rest by days. */
function addDuration(date: Civil, duration: Value, sign: 1 | -1): Civil {
  const unit = unitOf(duration);
  const parts = duration.kind === "number" ? (duration.parts ?? (unit ? [{ amount: duration.value, unit }] : [])) : [];
  if (parts.length === 0) throw new Unreadable("a date takes a duration");
  let out = date;
  for (const part of parts) {
    if (!sameDims(part.unit.dims, { time: 1 })) throw new Unreadable("a date takes a time");
    const amount = d.toNumber(part.amount) * sign;
    if (part.unit.label === "year") out = addMonths(out, Math.round(amount * 12));
    else if (part.unit.label === "month") out = addMonths(out, Math.round(amount));
    else out = addDays(out, Math.round((d.toNumber(baseOf(part.amount, part.unit)) * sign) / 86400));
  }
  return out;
}

function convertTo(value: Value, target: Unit): Value {
  if (value.kind === "span") return convertTo(withUnit(d.fromInt(BigInt(spanDays(value))), unitNamed("days", css)), target);
  const unit = unitOf(value);
  if (unit === undefined) throw new Unreadable("nothing to convert");
  let base = baseOf(amountOf(value), unit);
  if (!sameDims(unit.dims, target.dims)) {
    if (sameDims(unit.dims, { time: 1 }) && sameDims(target.dims, { angle: 1 })) base = d.mul(base, turn);
    else if (sameDims(unit.dims, { angle: 1 }) && sameDims(target.dims, { time: 1 })) base = exact(d.div(base, turn));
    else throw new Unreadable("different kinds");
  }
  return withUnit(fromBase(base, target), target);
}

/** A rate times an amount of its period, as $50/week × 12 weeks, with the period gone. Null when they do not cancel. */
function cancelled(rate: Value, time: Value): Value | null {
  const ut = unitOf(time);
  if (ut === undefined) return null;
  if (rate.kind === "money" && rate.per && sameDims(rate.per.dims, ut.dims)) return moneyPer(rate, exact(d.div(d.mul(rate.amount, baseOf(amountOf(time), ut)), rate.per.factor)), undefined);
  const over = unitOf(rate)?.over;
  if (over && sameDims(over.bottom.dims, ut.dims)) return withUnit(exact(d.div(d.mul(amountOf(rate), baseOf(amountOf(time), ut)), over.bottom.factor)), over.top);
  return null;
}

/** + and −, as Soulver reads them: x ± p% scales x, and a sum that starts with a percent stays one, reading a plain number as a fraction of one. */
/** A time on today's date where `zone` is, at a clock reading. */
function timeAt(zone: Zone, hour: number, minute: number): Value {
  const now = wallAt(zone, clock.now);
  const read: Civil = { y: now.y, m: now.m, d: now.d };
  return { kind: "time", at: instantOf(zone, { ...read, h: hour, min: minute }), zone, read, written: false };
}

/** A duration as hours and minutes, as 8 hours 35 minutes. */
function durationText(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const named = (n: number, one: string, many: string) => (n === 0 ? [] : [`${n} ${n === 1 ? one : many}`]);
  const words = [...named(Math.floor(minutes / 60), "hour", "hours"), ...named(minutes % 60, "minute", "minutes")];
  return words.length === 0 ? "0 minutes" : words.join(" ");
}

function addValues(a: Value, b: Value, sign: 1 | -1): Value {
  // Two clock times make the time between them, as 7:45am - 4:20pm is 8 hours 35 minutes.
  if (a.kind === "time" && b.kind === "time" && sign === -1) return { kind: "duration", seconds: Math.abs(a.at - b.at) / 1000, written: false };
  if (a.kind === "time" || b.kind === "time" || a.kind === "duration" || b.kind === "duration") throw new Unreadable("a time and a number");
  // A date and a duration make a date, and two dates make the span between them.
  if (a.kind === "date" && b.kind === "date" && sign === -1) return spanValue(a.date, b.date);
  if (a.kind === "date") return dateValue(addDuration(a.date, b, sign));
  if (b.kind === "date" && sign === 1) return dateValue(addDuration(b.date, a, 1));
  if (b.kind === "date" || a.kind === "span" || b.kind === "span") throw new Unreadable("a date and a number");
  const f = sign === 1 ? d.add : d.sub;
  if (a.kind === "percent") return percent(f(a.ratio, amountOf(b)));
  if (b.kind === "percent") return withAmount(a, d.mul(amountOf(a), f(d.one, b.ratio)));
  // A sum of two currencies converts into the left one, as €5 + $3.30 is €8.00 at EUR = 1.10 USD.
  if (a.kind === "money" && b.kind === "money" && a.currency !== b.currency) b = exchange(b, a.currency);
  if (a.kind === "money" && b.kind === "money" && (a.per || b.per)) {
    // Two rates add in the longer period, as $20/day + $300/week is $440.00/week.
    if (!a.per || !b.per || !sameDims(a.per.dims, b.per.dims) || a.currency !== b.currency) throw new Unreadable("a rate and an amount");
    const longer = d.compare(a.per.factor, b.per.factor) >= 0 ? a.per : b.per;
    const inLonger = (m: { amount: Decimal; per: Unit }) => exact(d.div(d.mul(m.amount, longer.factor), m.per.factor));
    return moneyPer(a, f(inLonger({ amount: a.amount, per: a.per }), inLonger({ amount: b.amount, per: b.per })), longer);
  }
  const ua = unitOf(a);
  const ub = unitOf(b);
  if (ua && ub) {
    if (!sameDims(ua.dims, ub.dims)) throw new Unreadable("different kinds");
    if (ua.offset !== undefined || ub.offset !== undefined) {
      if (ua.label !== ub.label) throw new Unreadable("temperatures on two scales");
      return withUnit(f(amountOf(a), amountOf(b)), ua);
    }
    // The larger unit wins, as Soulver's page says of 1km + 1,000m.
    const larger = d.compare(ua.factor, ub.factor) >= 0 ? ua : ub;
    return withUnit(fromBase(f(baseOf(amountOf(a), ua), baseOf(amountOf(b), ub)), larger), larger);
  }
  if (ua || ub) {
    if (a.kind === "money" || b.kind === "money") throw new Unreadable("money and a unit");
    return withUnit(f(amountOf(a), amountOf(b)), ua ?? ub);
  }
  return combine(a, b, f);
}

/** ×: a percent of an amount is a share of it in the amount's kind, as combine gives, but two percents make one. */
function multiplyValues(a: Value, b: Value): Value {
  if (a.kind === "percent" && b.kind === "percent") return percent(d.mul(a.ratio, b.ratio));
  const gone = cancelled(a, b) ?? cancelled(b, a);
  if (gone) return gone;
  const ua = unitOf(a);
  const ub = unitOf(b);
  if (ua && ub) return withUnit(d.mul(amountOf(a), amountOf(b)), productOf(ua, ub, 1));
  // Money times a time, as `$30 × 4 days`, reads as money a day, so the unit goes.
  if (a.kind === "money" || b.kind === "money") return combine(a, b, d.mul);
  if (ua || ub) return withUnit(d.mul(amountOf(a), amountOf(b)), ua ?? ub);
  return combine(a, b, d.mul);
}

/** ÷: a percent over a plain amount stays a percent. Anything else divides as combine does. */
function divideValues(a: Value, b: Value): Value {
  const quotient = (x: Decimal, y: Decimal) => exact(d.div(x, y));
  if (a.kind === "percent" && b.kind !== "percent") return percent(quotient(a.ratio, amountOf(b)));
  // 2/3 is a share as well as a number, so `2/3 of 600` reads as Soulver's percentage functions do.
  if (a.kind === "number" && b.kind === "number" && a.unit === undefined && b.unit === undefined) return { kind: "number", value: quotient(a.value, b.value), written: written(a, b), share: true };
  const ua = unitOf(a);
  const ub = unitOf(b);
  // Over a unit with no number, an amount becomes a rate: 3 hours/day, $30/day, 30/week.
  if (ub && isBare(b)) {
    if (a.kind === "money") {
      if (a.per) throw new Unreadable("a rate of a rate");
      return moneyPer(a, a.amount, ub);
    }
    if (a.kind === "number") return withUnit(a.value, ua ? productOf(ua, ub, -1) : perOf(ub), a.written);
  }
  if (a.kind === "money" && b.kind === "money" && b.per && !a.per && a.currency === b.currency) return withUnit(quotient(a.amount, b.amount), b.per);
  if (a.kind === "money" && ub && !a.per) return moneyPer(a, quotient(a.amount, amountOf(b)), ub);
  // An amount over a rate of its kind is the rate's period, as 120 km at 60 km/h is 2 hours.
  const top = ub?.over?.top;
  if (ua && ub?.over && top && sameDims(ua.dims, top.dims)) return withUnit(quotient(baseOf(amountOf(a), ua), d.mul(amountOf(b), top.factor)), ub.over.bottom);
  if (ua && ub) {
    if (sameDims(ua.dims, ub.dims)) return number(quotient(baseOf(amountOf(a), ua), baseOf(amountOf(b), ub)));
    return withUnit(quotient(amountOf(a), amountOf(b)), productOf(ua, ub, -1));
  }
  if (ub && a.kind === "number") return withUnit(quotient(a.value, amountOf(b)), perOf(ub));
  if (ub) throw new Unreadable("a percent over a unit");
  if (ua && b.kind !== "money") return withUnit(quotient(amountOf(a), amountOf(b)), ua);
  return combine(a, b, quotient);
}

const integer = (value: Value): bigint => {
  const x = amountOf(value);
  if (!d.isInteger(x)) throw new Unreadable("not a whole number");
  return d.toBigInt(x);
};
const whole = (value: bigint): Value => number(d.fromInt(value));

function gcd(a: bigint, b: bigint): bigint {
  const x = a < 0n ? -a : a;
  const y = b < 0n ? -b : b;
  return y === 0n ? x : gcd(y, x % y);
}

function factorial(n: bigint): bigint {
  if (n < 0n || n > 1000n) throw new Unreadable("factorial");
  let out = 1n;
  for (let i = 2n; i <= n; i += 1n) out *= i;
  return out;
}

/** n × (n−1) × … for k factors, divided by k! for a combination. */
function choose(n: bigint, k: bigint, combination: boolean): bigint {
  if (k < 0n || k > n || n > 10000n) throw new Unreadable("choose");
  let out = 1n;
  for (let i = 0n; i < k; i += 1n) out *= n - i;
  return combination ? out / factorial(k) : out;
}

function power(base: Decimal, exponent: Decimal): Decimal {
  if (d.isInteger(exponent) && exponent.m >= 0n && exponent.m <= 1000n) {
    let out = d.one;
    for (let i = 0n; i < exponent.m; i += 1n) out = d.mul(out, base);
    return out;
  }
  return float((x) => x ** d.toNumber(exponent))(base);
}

const scaleWords: Readonly<Record<string, bigint>> = { thousand: 3n, million: 6n, billion: 9n, trillion: 12n };

/** A number token's value, with its suffix or exponent. */
function numberOf(token: Extract<Token, { t: "num" }>): Decimal {
  const power = d.fromInt(10n ** BigInt(Math.abs(token.scale)));
  return token.scale < 0 ? exact(d.div(exact(d.parseDecimal(token.digits)), power)) : d.mul(exact(d.parseDecimal(token.digits)), power);
}

/** Words after which a currency word is a target or a rate's side, as `in USD` and `per EUR`. */
const towardWords = new Set(["in", "to", "as", "into", "per"]);

/** Words that name a currency, as cur tokens: after an amount, a scale word, a conversion word, a slash or `per`, or before an amount when the code is a common one. */
function withCurrencies(tokens: readonly Token[]): Token[] {
  return tokens.map((token, k) => {
    if (token.t !== "word") return token;
    const before = tokens[k - 1];
    const after = before?.t === "num" || (before?.t === "word" && (towardWords.has(before.w) || before.w in scaleWords)) || (before?.t === "op" && before.o === "/");
    const code = after || tokens[k + 1]?.t === "num" ? currencyOf(token.raw, after) : undefined;
    return code === undefined ? token : { t: "cur", code };
  });
}

/** A line's own rate, `at 1.05 USD/EUR`, `@ 80 RUB/EUR` or `at 1.5 USD per EUR`, taken out of its tokens into `lineRates`. */
function withoutLineRate(tokens: readonly Token[]): Token[] {
  for (let k = 0; k + 4 < tokens.length; k += 1) {
    const [word, amount, top, slash, bottom] = tokens.slice(k, k + 5);
    if (word?.t !== "word" || word.w !== "at" || amount?.t !== "num" || top?.t !== "cur" || bottom?.t !== "cur") continue;
    if (!((slash?.t === "op" && slash.o === "/") || (slash?.t === "word" && slash.w === "per"))) continue;
    if (d.compare(numberOf(amount), d.zero) === 0) throw new Unreadable("an exchange rate of zero");
    lineRates.set(`${bottom.code}>${top.code}`, numberOf(amount));
    return [...tokens.slice(0, k), ...tokens.slice(k + 5)];
  }
  return [...tokens];
}
const logBase = (x: Decimal, base: Decimal) => exact(d.fromNumber(Math.log(d.toNumber(x)) / Math.log(d.toNumber(base))));
const pi = d.parseDecimal("3.14159265358979323846264338327950288") ?? d.zero;
const eValue = d.parseDecimal("2.71828182845904523536028747135266250") ?? d.zero;

const functions: Readonly<Record<string, (x: Decimal) => Decimal>> = {
  sqrt: float(Math.sqrt),
  cbrt: float(Math.cbrt),
  abs: (x) => (d.compare(x, d.zero) < 0 ? d.neg(x) : x),
  ln: float(Math.log),
  log: float(Math.log10),
  log10: float(Math.log10),
  log2: float(Math.log2),
  exp: float(Math.exp),
  round: (x) => d.round(x, 0, "half-up"),
  ceil: (x) => d.round(x, 0, "ceil"),
  floor: (x) => d.round(x, 0, "floor"),
  fact: (x) => {
    if (!d.isInteger(x)) throw new Unreadable("factorial");
    return d.fromInt(factorial(x.m));
  },
  sin: float(Math.sin),
  cos: float(Math.cos),
  tan: float(Math.tan),
  asin: float(Math.asin),
  acos: float(Math.acos),
  atan: float(Math.atan),
  arcsin: float(Math.asin),
  arccos: float(Math.acos),
  arctan: float(Math.atan),
  sinh: float(Math.sinh),
  cosh: float(Math.cosh),
  tanh: float(Math.tanh),
  asinh: float(Math.asinh),
  acosh: float(Math.acosh),
  atanh: float(Math.atanh),
};

const ratioOf = (value: Value | undefined): Decimal => amountOf(need(value));

/** A rate in another period, as $30/day is what per year. */
function perIn(value: Value | undefined, period: Value | undefined): Value {
  const rate = need(value);
  const unit = unitOf(need(period));
  if (unit === undefined) throw new Unreadable("per what");
  if (rate.kind === "money" && rate.per) return moneyPer(rate, exact(d.div(d.mul(rate.amount, unit.factor), rate.per.factor)), unit);
  const over = unitOf(rate)?.over;
  if (over === undefined) throw new Unreadable("not a rate");
  return convertTo(rate, over.top ? productOf(over.top, unit, -1) : perOf(unit));
}

/** `at`: a time at a rate per that time is the rate's amount, and an amount at a rate is the time it takes. */
function atRate(left: Value, rate: Value): Value {
  if (d.compare(amountOf(rate), d.zero) < 0) throw new Unreadable("a rate below zero");
  const ul = unitOf(left);
  const period = rate.kind === "money" ? rate.per : unitOf(rate)?.over?.bottom;
  if (ul && period && sameDims(ul.dims, period.dims)) return multiplyValues(rate, left);
  return divideValues(left, rate);
}
/** The change from one amount to another, as a percent of the first. */
const changeOf = (from: Value | undefined, to: Value | undefined): Value => percent(exact(d.div(d.sub(ratioOf(to), ratioOf(from)), ratioOf(from))));
const multiplier = (value: Decimal): Value => ({ kind: "number", value, written: false, times: true });

/** The whole that `part` is `share` of, in the part's kind. */
const wholeOf = (part: Value | undefined, share: Decimal): Value => withAmount(need(part), exact(d.div(ratioOf(part), share)));

const dateOf = (value: Value | undefined): Civil => {
  const found = need(value);
  if (found.kind !== "date") throw new Unreadable("not a date");
  return found.date;
};
/** `days since July 15` and its kin: the span in the unit the sentence names. */
const spanIn = (unit: Value | undefined, from: Civil, to: Civil): Value => {
  const target = unitOf(need(unit));
  if (target === undefined) throw new Unreadable("in what");
  return convertTo(spanValue(from, to), target);
};

/** Sentences such as `6 is to 60 as 8 is to what`: literal words, with `$` for an expression. */
/** Where this evaluation's random draws come from. */
let draw: () => number = Math.random;

/**
 * Soulver's `random number between 1 and 10`: a whole number, both bounds included, between whole
 * bounds at least 2 apart, and any number from the lower up to the higher otherwise, so `between 0
 * and 1` is not a coin flip.
 */
function randomBetween(a: Value | undefined, b: Value | undefined): Value {
  const [low, high] = [ratioOf(a), ratioOf(b)].sort(d.compare);
  if (low === undefined || high === undefined) throw new Unreadable("between what");
  if (d.isInteger(low) && d.isInteger(high) && d.toNumber(high) - d.toNumber(low) >= 2) {
    const span = d.toNumber(high) - d.toNumber(low) + 1;
    return number(d.add(low, d.fromInt(BigInt(Math.floor(draw() * span)))));
  }
  return number(exact(d.fromNumber(d.toNumber(low) + draw() * (d.toNumber(high) - d.toNumber(low)))));
}

const sentences: readonly (readonly [readonly string[], (slots: Value[]) => Value])[] = [
  // Before `$ between $ and $`, which would read `random number` as a unit of time.
  [["random", "number", "between", "$", "and", "$"], ([a, b]) => randomBetween(a, b)],
  [["week", "of", "year"], () => number(d.fromInt(BigInt(isoWeek(clock.today))))],
  [["week", "number", "on", "$"], ([x]) => number(d.fromInt(BigInt(isoWeek(dateOf(x)))))],
  [["day", "number", "on", "$"], ([x]) => number(d.fromInt(BigInt(dayOfYear(dateOf(x)))))],
  [["day", "of", "year", "on", "$"], ([x]) => number(d.fromInt(BigInt(dayOfYear(dateOf(x)))))],
  [["day", "of", "month", "on", "$"], ([x]) => number(d.fromInt(BigInt(dateOf(x).d)))],
  [["day", "of", "year"], () => number(d.fromInt(BigInt(dayOfYear(clock.today))))],
  [["day", "of", "month"], () => number(d.fromInt(BigInt(clock.today.d)))],
  [["$", "since", "$"], ([u, x]) => spanIn(u, dateOf(x), clock.today)],
  [["$", "till", "$"], ([u, x]) => spanIn(u, clock.today, dateOf(x))],
  [["$", "until", "$"], ([u, x]) => spanIn(u, clock.today, dateOf(x))],
  [["$", "between", "$", "and", "$"], ([u, x, y]) => spanIn(u, dateOf(x), dateOf(y))],
  // Before `$ is $, what is $`, which would read `if 20` as its first slot.
  [["if", "$", "is", "$", ",", "what", "is", "$"], ([a, p, q]) => withAmount(need(a), exact(d.div(d.mul(ratioOf(a), ratioOf(q)), ratioOf(p))))],
  [["$", "is", "$", "of", "what"], ([a, p]) => wholeOf(a, ratioOf(p))],
  // Soulver's odds: `5% is 1 in what` is 1/20.
  [["$", "is", "$", "in", "what"], ([p, n]) => ({ kind: "number", value: ratioOf(p), written: false, odds: ratioOf(n) })],
  [["$", "is", "$", "off", "what"], ([a, p]) => wholeOf(a, d.sub(d.one, ratioOf(p)))],
  [["$", "is", "$", "on", "what"], ([a, p]) => wholeOf(a, d.add(d.one, ratioOf(p)))],
  [["$", "of", "what", "is", "$"], ([p, b]) => wholeOf(b, ratioOf(p))],
  [["$", "on", "what", "is", "$"], ([p, b]) => wholeOf(b, d.add(d.one, ratioOf(p)))],
  [["$", "off", "what", "is", "$"], ([p, b]) => wholeOf(b, d.sub(d.one, ratioOf(p)))],
  [["$", "is", "$", ",", "what", "is", "$"], ([p, a, b]) => percent(exact(d.div(d.mul(ratioOf(p), ratioOf(b)), ratioOf(a))))],
  [["$", "to", "$", "is", "what", "%"], ([a, b]) => changeOf(a, b)],
  [["$", "to", "$", "as", "%"], ([a, b]) => changeOf(a, b)],
  [["$", "is", "what", "%", "off", "$"], ([a, b]) => percent(exact(d.div(d.sub(ratioOf(b), ratioOf(a)), ratioOf(b))))],
  [["$", "as", "a", "%", "off", "$"], ([a, b]) => percent(exact(d.div(d.sub(ratioOf(b), ratioOf(a)), ratioOf(b))))],
  [["$", "is", "what", "%", "on", "$"], ([a, b]) => changeOf(b, a)],
  [["$", "as", "a", "%", "on", "$"], ([a, b]) => changeOf(b, a)],
  [["$", "is", "what", "%", "of", "$"], ([a, b]) => percent(exact(d.div(ratioOf(a), ratioOf(b))))],
  [["$", "as", "a", "%", "of", "$"], ([a, b]) => percent(exact(d.div(ratioOf(a), ratioOf(b))))],
  // The same sentences without "a", and asked the other way round, `what % of 200 is 50` (issues #8, #9).
  [["$", "as", "%", "of", "$"], ([a, b]) => percent(exact(d.div(ratioOf(a), ratioOf(b))))],
  [["$", "as", "%", "on", "$"], ([a, b]) => changeOf(b, a)],
  [["$", "as", "%", "off", "$"], ([a, b]) => percent(exact(d.div(d.sub(ratioOf(b), ratioOf(a)), ratioOf(b))))],
  [["what", "%", "of", "$", "is", "$"], ([b, a]) => percent(exact(d.div(ratioOf(a), ratioOf(b))))],
  [["what", "%", "on", "$", "is", "$"], ([b, a]) => changeOf(b, a)],
  [["what", "%", "off", "$", "is", "$"], ([b, a]) => percent(exact(d.div(d.sub(ratioOf(b), ratioOf(a)), ratioOf(b))))],
  // Soulver's multipliers mirror the percent sentences: `50 as x of 5` is 10x, `2 as x on 1` 1x, `1 as x off 2` 0.5x.
  ...["x", "multiplier", "multiple"].flatMap((w): (readonly [readonly string[], (slots: Value[]) => Value])[] => [
    [["$", "as", w, "of", "$"], ([a, b]) => multiplier(exact(d.div(ratioOf(a), ratioOf(b))))],
    [["$", "as", w, "on", "$"], ([a, b]) => multiplier(exact(d.div(d.sub(ratioOf(a), ratioOf(b)), ratioOf(b))))],
    [["$", "as", w, "off", "$"], ([a, b]) => multiplier(exact(d.div(d.sub(ratioOf(b), ratioOf(a)), ratioOf(b))))],
    [["$", "to", "$", "is", "what", w], ([a, b]) => multiplier(exact(d.div(ratioOf(b), ratioOf(a))))],
    [["$", "to", "$", "as", w], ([a, b]) => multiplier(exact(d.div(ratioOf(b), ratioOf(a))))],
  ]),
  [["$", "in", "$", "is", "what", "%"], ([a, b]) => percent(exact(d.div(ratioOf(a), ratioOf(b))))],
  [["$", "is", "what", "%"], ([a]) => percent(ratioOf(a))],
  [["$", "is", "what", "per", "$"], ([a, period]) => perIn(a, period)],
  [["$", "is", "to", "$", "as", "$", "is", "to", "what"], ([a, b, c]) => proportion(c, b, a)],
  [["$", "is", "to", "$", "as", "what", "is", "to", "$"], ([a, b, x]) => proportion(x, a, b)],
  [["$", "is", "$", "to", "what", "power"], ([a, b]) => number(logBase(amountOf(need(a)), amountOf(need(b))))],
  [["$", "is", "$", "to", "the", "what", "power"], ([a, b]) => number(logBase(amountOf(need(a)), amountOf(need(b))))],
];

function need(value: Value | undefined): Value {
  if (value === undefined) throw new Unreadable("missing slot");
  return value;
}

/** z × y ÷ x, the unknown in `x is to y as z is to what`, with x and y compared in base units. */
function proportion(z: Value | undefined, y: Value | undefined, x: Value | undefined): Value {
  const [ux, uy] = [unitOf(need(x)), unitOf(need(y))];
  const scale = ux && uy && sameDims(ux.dims, uy.dims) ? exact(d.div(baseOf(amountOf(need(y)), uy), baseOf(amountOf(need(x)), ux))) : exact(d.div(amountOf(need(y)), amountOf(need(x))));
  return smallerUnder1(withAmount(need(z), d.mul(amountOf(need(z)), scale)));
}

/** A metric length under one reads in the next smaller unit that keeps it whole, as Soulver shows 5 mm for 0.5 cm. */
function smallerUnder1(value: Value): Value {
  const unit = unitOf(value);
  const amount = amountOf(value);
  const size = d.compare(amount, d.zero) < 0 ? d.neg(amount) : amount;
  if (unit === undefined || !["km", "m", "cm"].includes(unit.label) || d.compare(size, d.one) >= 0) return value;
  for (const label of ["m", "cm", "mm"]) {
    const smaller = unitNamed(label, css);
    if (smaller === undefined || d.compare(smaller.factor, unit.factor) >= 0) continue;
    const moved = convertTo(value, smaller);
    const movedSize = amountOf(moved);
    if (d.compare(d.compare(movedSize, d.zero) < 0 ? d.neg(movedSize) : movedSize, d.one) >= 0) return moved;
  }
  return value;
}

function isWord(token: Read | undefined, word: string): boolean {
  return token?.t === "word" && token.w === word;
}

/** Slot runs for a sentence that fits the whole line, or null. */
function fit(pattern: readonly string[], p: number, tokens: readonly Read[], at: number): Read[][] | null {
  if (p === pattern.length) return at === tokens.length ? [] : null;
  const part = pattern[p];
  if (part !== "$") {
    const token = tokens[at];
    const matches = part === "%" || part === "," ? token?.t === "op" && token.o === part : isWord(token, part ?? "");
    return matches ? fit(pattern, p + 1, tokens, at + 1) : null;
  }
  for (let end = at + 1; end <= tokens.length; end += 1) {
    const rest = fit(pattern, p + 1, tokens, end);
    if (rest !== null) return [tokens.slice(at, end), ...rest];
  }
  return null;
}

/** A value rounded to `places`, which money keeps for its answer. */
function roundedTo(value: Value, places: number, mode: d.Rounding): Value {
  const amount = d.round(amountOf(value), places, mode);
  if (value.kind === "money") return { ...value, amount, rounded: Math.max(places, 0) };
  if (value.kind === "percent") return { ...value, ratio: d.round(value.ratio, places + 2, mode) };
  return withAmount(value, amount);
}

/** A value to the nearest multiple of `step`. */
function nearest(value: Value, step: { readonly size: Decimal; readonly over?: number }, mode: d.Rounding): Value {
  const amount = d.mul(d.round(exact(d.div(amountOf(value), step.size)), 0, mode), step.size);
  if (value.kind === "money") return { ...value, amount, rounded: 0 };
  // `nearest 16th` answers in sixteenths, as 9/16.
  if (step.over !== undefined && value.kind === "number" && value.unit === undefined) return { kind: "number", value: amount, written: false, over: step.over };
  return withAmount(value, amount);
}

/** Words that name how to write an answer, which are never prose either, so `2.5 in hex` answers nothing rather than 2.5. */
const formats = new Set(["hex", "hexadecimal", "binary", "octal", "sci", "scientific", "dp", "digits"]);

/** A Pratt parser that works the value out as it reads. Binding powers, low to high: `as` 1, `|` and `xor` 4, `&` 6, shifts 8, `and` 9, `+` 10, `×` 20, unary 30, `^` 40. */
function expression(tokens: readonly Read[], start?: Value): Value {
  let at = 0;
  const peek = (k = 0) => tokens[at + k];
  const word = (w: string, k = 0) => isWord(peek(k), w);
  const op = (o: string, k = 0) => {
    const token = peek(k);
    return token?.t === "op" && token.o === o;
  };
  const expect = (w: string) => {
    if (!word(w) && !op(w)) throw new Unreadable(`wanted ${w}`);
    at += 1;
  };

  function primary(): Value {
    const token = peek();
    if (token === undefined) throw new Unreadable("ran out");
    at += 1;
    if (token.t === "value") return token.value;
    if (token.t === "op") {
      if (token.o === "-") {
        const inner = parse(30);
        return withAmount(inner, d.neg(amountOf(inner)));
      }
      if (token.o === "+") return parse(30);
      if (token.o === "(") {
        const inner = parse(0);
        expect(")");
        return token.fraction && inner.kind === "number" ? quantity(inner) : inner;
      }
      throw new Unreadable(`operator ${token.o}`);
    }
    if (token.t === "cur") {
      const amount = primary();
      if (amount.kind !== "number") throw new Unreadable("money twice");
      return moneyOf(amount, token.code);
    }
    if (token.t === "num") {
      let value = numberOf(token);
      const next = peek();
      const scaleWord = next?.t === "word" ? scaleWords[next.w] : undefined;
      if (scaleWord !== undefined) {
        value = d.mul(value, d.fromInt(10n ** scaleWord));
        at += 1;
      }
      // A code after the amount, as `50 EUR`, `2M eur` or `5 €`.
      const sign = peek();
      if (sign?.t === "cur") {
        at += 1;
        return moneyOf({ kind: "number", value, written: token.notation }, sign.code);
      }
      // A % against the number, or the word percent, makes a percent. A % after a space converts instead.
      const after = peek();
      if ((after?.t === "op" && after.o === "%" && !after.spaced) || word("percent")) {
        at += 1;
        return percent(exact(d.div(value, d.fromInt(100n))));
      }
      return quantity(number(value, token.notation));
    }
    if (token.t !== "word") throw new Unreadable("a mark");
    const w = token.w;
    // hex(99), bin(0x73) and oct(64) write in a base, and int() drops the fraction.
    if ((w === "hex" || w === "bin" || w === "oct" || w === "int") && op("(")) {
      const arg = amountOf(primary());
      if (w === "int") return number(d.round(arg, 0, "down"));
      return { kind: "number", value: arg, written: false, radix: w === "hex" ? 16 : w === "bin" ? 2 : 8 };
    }
    if (w === "fromunix") {
      const seconds = amountOf(op("(") ? primary() : parse(40));
      return { kind: "time", at: d.toNumber(seconds) * 1000, zone: clock.zone, read: clock.today, written: false };
    }
    // `a day` with nothing before it is one day, as in `seconds in a day`.
    if (w === "a") {
      const found = unitAt(0);
      if (found) {
        at += found.length;
        return bareValue(found.unit);
      }
    }
    if (w === "pi") return number(pi);
    if (w === "e") return number(eValue);
    if (w === "half" && word("of")) {
      at += 1;
      const x = parse(20);
      return withAmount(x, d.mul(amountOf(x), exact(d.parseDecimal("0.5"))));
    }
    if ((w === "square" || w === "cube") && word("root") && word("of", 1)) {
      at += 2;
      return number((w === "square" ? float(Math.sqrt) : float(Math.cbrt))(amountOf(parse(20))));
    }
    if (w === "root") {
      const degreeOf = amountOf(parse(40));
      if (word("of")) at += 1;
      const radicand = amountOf(parse(20));
      return number(float((x) => x ** (1 / d.toNumber(degreeOf)))(radicand));
    }
    if (w === "log" && !op("(")) {
      const x = amountOf(parse(40));
      if (word("base")) {
        at += 1;
        return number(logBase(x, amountOf(parse(40))));
      }
      // Numi's `log 2 (10)` is the base-2 logarithm of 10.
      if (op("(")) return number(logBase(amountOf(primary()), x));
      return number(float(Math.log10)(x));
    }
    if ((w === "larger" || w === "greater" || w === "smaller" || w === "lesser") && word("of")) {
      at += 1;
      const a = parse(9);
      expect("and");
      const b = parse(9);
      const aBigger = d.compare(amountOf(a), amountOf(b)) >= 0;
      return (w === "larger" || w === "greater") === aBigger ? a : b;
    }
    if ((w === "midpoint" || w === "halfway") && word("between")) {
      at += 1;
      const a = parse(9);
      expect("and");
      const b = parse(9);
      if (a.kind === "date" && b.kind === "date") return dateValue(fromDayNumber(Math.floor((dayNumber(a.date) + dayNumber(b.date)) / 2)));
      return combine(a, b, (x, y) => exact(d.div(d.add(x, y), d.fromInt(2n))));
    }
    if ((w === "gcd" || w === "lcm") && word("of")) {
      at += 1;
      const a = integer(parse(9));
      expect("and");
      const b = integer(parse(9));
      const g = gcd(a, b);
      return whole(w === "gcd" ? g : g === 0n ? 0n : (a * b < 0n ? -(a * b) : a * b) / g);
    }
    if (w === "clamp") {
      const x = parse(9);
      const between = word("between");
      expect(between ? "between" : "from");
      const low = parse(9);
      expect(between ? "and" : "to");
      const high = parse(9);
      if (d.compare(amountOf(x), amountOf(low)) < 0) return low;
      if (d.compare(amountOf(x), amountOf(high)) > 0) return high;
      return x;
    }
    if (w === "remainder" && word("of")) {
      at += 1;
      const a = parse(20);
      expect("divided");
      expect("by");
      return combine(a, parse(20), (x, y) => d.sub(x, d.mul(d.round(exact(d.div(x, y)), 0, "floor"), y)));
    }
    const fn = functions[w];
    if (fn) {
      const arg = op("(") ? primary() : parse(40);
      const unit = unitOf(arg);
      // An angle goes in as radians, so sin 45° and sin(90 degrees) read as written.
      if (unit && sameDims(unit.dims, { angle: 1 })) return number(fn(baseOf(amountOf(arg), unit)));
      // Rounding keeps the unit, as round(1 month in days) is 30 days.
      if (unit && ["round", "ceil", "floor", "abs"].includes(w)) return withUnit(fn(amountOf(arg)), unit);
      return number(fn(amountOf(arg)));
    }
    // A unit with no number, as `km` in `km m`, is one of it.
    const bare = unitAt(-1);
    if (bare) {
      at += bare.length - 1;
      return { kind: "number", value: d.one, written: false, unit: bare.unit, bare: true };
    }
    throw new Unreadable(`word ${w}`);
  }

  /** An amount in a currency. `$30/hour` is one rate, so it binds before × does. */
  function moneyOf(amount: Extract<Value, { kind: "number" }>, code: string): Value {
    const money: Value = { kind: "money", amount: amount.value, currency: code, written: amount.written };
    if (op("/") && peek(2)?.t !== "num") {
      const per = unitAt(1);
      if (per) {
        at += 1 + per.length;
        return divideValues(money, bareValue(per.unit));
      }
    }
    return money;
  }

  /** The step after `nearest`: a number, or ten, hundred, thousand or million. */
  function step(): { readonly size: Decimal; readonly over?: number } {
    const named: Readonly<Record<string, bigint>> = { ten: 10n, hundred: 100n, thousand: 1000n, million: 1000000n };
    const token = peek();
    // `nearest 16th` is a sixteenth.
    if (token?.t === "num" && token.ordinal) {
      at += 1;
      return { size: exact(d.div(d.one, numberOf(token))), over: Number(token.digits) };
    }
    const size = token?.t === "word" ? named[token.w] : undefined;
    if (size !== undefined) {
      at += 1;
      return { size: d.fromInt(size) };
    }
    return { size: amountOf(primary()) };
  }

  /** The unit the words at `k` name, with `sq`, `square`, `cu` or `cubic` before a length, and how many words it takes. */
  function unitAt(k: number): { readonly unit: Unit; readonly length: number } | undefined {
    const first = peek(k);
    if (first?.t !== "word") return undefined;
    if (["sq", "square", "cu", "cubic", "cb"].includes(first.w)) {
      const next = peek(k + 1);
      const base = next?.t === "word" ? unitNamed(next.raw, css) : undefined;
      const raised = base === undefined ? undefined : powerOf(base, first.w === "sq" || first.w === "square" ? 2 : 3);
      return raised === undefined ? undefined : { unit: raised, length: 2 };
    }
    const unit = unitNamed(first.raw, css);
    return unit === undefined ? undefined : { unit, length: 1 };
  }

  /** A number takes the unit after it, and Numi's `1 meter 20 cm` reads in its last unit. */
  function quantity(value: Value): Value {
    if (value.kind !== "number") return value;
    const found = unitAt(0);
    if (found === undefined) return value;
    at += found.length;
    let unit = found.unit;
    const parts: Part[] = [{ amount: value.value, unit }];
    // A unit over a unit, as km/h, binds before × does, so 2 hours * 60 km/h is 120 km.
    if (op("/") && peek(2)?.t !== "num") {
      const per = unitAt(1);
      if (per) {
        at += 1 + per.length;
        unit = productOf(unit, per.unit, -1);
      }
    }
    let amount = value.value;
    for (let next = peek(); next?.t === "num"; next = peek()) {
      const named = peek(1);
      let more = named?.t === "word" ? unitNamed(named.raw, css) : undefined;
      // After hours, m and s are minutes and seconds, as in 12h 30m.
      if (named?.t === "word" && sameDims(unit.dims, { time: 1 }) && (named.w === "m" || named.w === "s")) more = unitNamed(named.w === "m" ? "min" : "s", css);
      if (more === undefined || !sameDims(more.dims, unit.dims)) break;
      at += 2;
      const added = exact(d.parseDecimal(next.digits));
      parts.push({ amount: added, unit: more });
      amount = fromBase(d.add(baseOf(amount, unit), baseOf(added, more)), more);
      unit = more;
    }
    return { kind: "number", value: amount, written: value.written, unit, ...(parts.length > 1 ? { parts } : {}) };
  }

  /** The value after `as`, `to`, `in` or `into`. */
  function convert(value: Value): Value {
    // A time shown somewhere else: 6pm Sydney in Chicago.
    if (value.kind === "time") {
      const place = peek();
      if (place?.t !== "zone") throw new Unreadable("in which place");
      at += 1;
      return { ...value, zone: place.zone };
    }
    // A date to a date is the span between them, and 1978 to 2021 the years between.
    const next = peek();
    // Money in another currency: 50 EUR in USD.
    if (value.kind === "money" && next?.t === "cur" && !op("/", 1)) {
      at += 1;
      return exchange(value, next.code);
    }
    if (value.kind === "date" && next?.t === "value" && next.value.kind === "date") {
      at += 1;
      return spanValue(value.date, next.value.date);
    }
    const first = value.kind === "number" && !value.unit && d.isInteger(value.value) ? d.toNumber(value.value) : NaN;
    const last = next?.t === "num" ? Number(next.digits) : NaN;
    if (first >= 1000 && first <= 9999 && last >= 1000 && last <= 9999) {
      at += 1;
      return spanValue({ y: first, m: 1, d: 1 }, { y: last, m: 1, d: 1 });
    }
    if (op("%") || word("percent")) {
      at += 1;
      return value.kind === "percent" ? value : percent(amountOf(value));
    }
    if (word("number") || word("decimal") || word("dec")) {
      at += 1;
      return number(amountOf(value), value.written);
    }
    // `20/5 as multiplier` is 4x, and `150% as x` 1.5x.
    if (word("x") || word("multiplier") || word("multiple")) {
      if (value.kind !== "number" && value.kind !== "percent") throw new Unreadable("a multiplier of a number");
      if (value.kind === "number" && value.unit !== undefined) throw new Unreadable("a multiplier with a unit");
      at += 1;
      return multiplier(amountOf(value));
    }
    // `2/10 as fraction` is 1/5, and `50% as fraction` 1/2.
    if (word("fraction") || word("fractions")) {
      if (value.kind !== "number" && value.kind !== "percent") throw new Unreadable("a fraction of a number");
      if (value.kind === "number" && value.unit !== undefined) throw new Unreadable("a fraction with a unit");
      at += 1;
      return { kind: "number", value: amountOf(value), written: false, fraction: true };
    }
    // `in hex`, `in binary`, `to octal`, `as base 8`, `in sci`.
    const radixWords: Readonly<Record<string, 2 | 8 | 16>> = { hex: 16, hexadecimal: 16, binary: 2, octal: 8 };
    const asRadix = next?.t === "word" ? radixWords[next.w] : undefined;
    if (asRadix !== undefined || word("base")) {
      at += 1;
      const radix = asRadix ?? d.toNumber(amountOf(primary()));
      if (value.kind !== "number" || value.unit || !d.isInteger(value.value)) throw new Unreadable("a whole plain number in a base");
      if (radix === 10) return number(value.value);
      if (radix !== 2 && radix !== 8 && radix !== 16) throw new Unreadable("base 2, 8, 10 or 16");
      return { kind: "number", value: value.value, written: false, radix };
    }
    if (word("sci") || word("scientific")) {
      if (value.kind !== "number") throw new Unreadable("a number in scientific notation");
      at += 1;
      return { ...value, written: false, sci: true };
    }
    // `to 2 dp`, `to 5 digits`, `to nearest 10`.
    if (next?.t === "num" && (word("dp", 1) || word("digits", 1))) {
      at += 2;
      return roundedTo(value, Number(next.digits), "half-up");
    }
    if (word("nearest")) {
      at += 1;
      return nearest(value, step(), "half-up");
    }
    // A distance in a time is a pace, as 5 km in 25 min is 05:00/km.
    const distance = unitOf(value);
    if (distance && sameDims(distance.dims, { length: 1 }) && !isBare(value) && peek()?.t === "num") {
      const took = parse(2);
      const span = unitOf(took);
      if (span === undefined || !sameDims(span.dims, { time: 1 })) throw new Unreadable("a pace needs a time");
      return withUnit(exact(d.div(exact(d.div(baseOf(amountOf(took), span), d.fromInt(60n))), amountOf(value))), paceOf(distance));
    }
    // A money rate in another period: €30/day in €/month.
    const sign = peek();
    if (value.kind === "money" && value.per && sign?.t === "cur" && sign.code === value.currency && op("/", 1)) {
      const period = unitAt(2);
      if (period === undefined) throw new Unreadable("per what");
      at += 2 + period.length;
      return perIn(value, bareValue(period.unit));
    }
    // A rate in another period with no top: 30/week as / month.
    if (op("/")) {
      const period = unitAt(1);
      if (period) {
        at += 1 + period.length;
        return perIn(value, bareValue(period.unit));
      }
    }
    // Soulver's `meters in 10 km` and `seconds in a day` measure what follows in the unit before `in`.
    if (value.kind === "number" && value.bare && value.unit && (peek()?.t === "num" || peek()?.t === "value" || word("a"))) {
      if (word("a")) at += 1;
      return convertTo(parse(2), value.unit);
    }
    const found = unitAt(0);
    if (found) {
      at += found.length;
      let target = found.unit;
      if (op("/")) {
        const per = unitAt(1);
        if (per) {
          at += 1 + per.length;
          target = productOf(target, per.unit, -1);
        }
      }
      return convertTo(value, target);
    }
    throw new Unreadable("conversion");
  }

  function infix(left: Value, minBp: number): Value | null {
    const token = peek();
    if (token === undefined) return null;
    const binds = (bp: number) => bp > minBp;
    const binary = (count: number, bp: number, f: (a: Value, b: Value) => Value, rightBp = bp) => {
      at += count;
      return f(left, parse(rightBp));
    };
    const plus = (a: Value, b: Value) => addValues(a, b, 1);
    const minus = (a: Value, b: Value) => addValues(a, b, -1);
    const raised = (a: Value, b: Value) => combine(a, b, power);
    const modulo = (a: Value, b: Value) => combine(a, b, (x, y) => d.sub(x, d.mul(d.round(exact(d.div(x, y)), 0, "floor"), y)));
    const bits = (count: number, bp: number, f: (x: bigint, y: bigint) => bigint) => {
      at += count;
      return whole(f(integer(left), integer(parse(bp))));
    };
    if (token.t === "op") {
      const o = token.o;
      if ((o === "+" || o === "-") && binds(10)) return binary(1, 10, o === "+" ? plus : minus);
      if (o === "*" && binds(20)) return binary(1, 20, multiplyValues);
      if (o === "/" && binds(20)) return binary(1, 20, divideValues);
      if (o === "^" && binds(40)) return binary(1, 40, raised, 39);
      if (o === "(" && binds(20)) return multiplyValues(left, primary());
      if (o === "%" && token.spaced && binds(1)) {
        at += 1;
        return left.kind === "percent" ? left : percent(amountOf(left));
      }
      if (o === "&" && binds(6)) return bits(1, 6, (x, y) => x & y);
      if (o === "|" && binds(4)) return bits(1, 4, (x, y) => x | y);
      if (o === "<<" && binds(8)) return bits(1, 8, (x, y) => x << y);
      if (o === ">>" && binds(8)) return bits(1, 8, (x, y) => x >> y);
      return null;
    }
    if (token.t !== "word") return null;
    const w = token.w;
    // Two unit words, as `km m`, convert the first into the second.
    if (left.kind === "number" && left.bare && binds(1)) {
      const found = unitAt(0);
      if (found && at + found.length === tokens.length) {
        at += found.length;
        return convertTo(left, found.unit);
      }
    }
    // `5.5 rounded`, `rounded down`, `rounded up to nearest 5`.
    if (w === "rounded" && binds(1)) {
      at += 1;
      const mode: d.Rounding = word("down") ? "floor" : word("up") ? "ceil" : "half-up";
      if (word("down") || word("up")) at += 1;
      if (word("to") && word("nearest", 1)) {
        at += 2;
        return nearest(left, step(), mode);
      }
      return roundedTo(left, 0, mode);
    }
    // `5 km cast miles` changes the unit and keeps the number.
    if (w === "cast" && binds(1)) {
      at += 1;
      const found = unitAt(0);
      if (found === undefined) throw new Unreadable("cast to what");
      at += found.length;
      return withUnit(amountOf(left), found.unit, left.written);
    }
    // `per week` and `a day` after an amount make it a rate; `for a year` and `at` apply one.
    if ((w === "per" || (w === "a" && unitAt(1) !== undefined)) && binds(20)) {
      const found = unitAt(1);
      if (found) {
        at += 1 + found.length;
        return divideValues(left, bareValue(found.unit));
      }
    }
    // The rate after `for` or `at` runs to the next + or −, so $30/hour stays one rate.
    // `3 weeks after March 14, 2019`, `28 days before March 12`, `4 days from now`, `3 days ago`.
    const lasting = unitOf(left);
    if ((w === "after" || w === "from" || w === "before") && lasting && sameDims(lasting.dims, { time: 1 }) && binds(15)) {
      at += 1;
      const date = parse(15);
      if (date.kind !== "date") throw new Unreadable("after what");
      return dateValue(addDuration(date.date, left, w === "before" ? -1 : 1));
    }
    if (w === "ago" && lasting && sameDims(lasting.dims, { time: 1 }) && binds(15)) {
      at += 1;
      return dateValue(addDuration(clock.today, left, -1));
    }
    if (w === "through" && left.kind === "date" && binds(1)) {
      at += 1;
      const last = parse(1);
      if (last.kind !== "date") throw new Unreadable("through what");
      return spanValue(left.date, last.date, true);
    }
    if (w === "for" && binds(15)) {
      at += 1;
      return multiplyValues(left, parse(10));
    }
    if (w === "at" && binds(25)) {
      at += 1;
      return atRate(left, parse(10));
    }
    if ((w === "plus" || w === "with") && binds(10)) return binary(1, 10, plus);
    if (w === "and" && binds(9)) return binary(1, 9, plus);
    if ((w === "minus" || w === "subtract" || w === "without") && binds(10)) return binary(1, 10, minus);
    if ((w === "times" || w === "mul") && binds(20)) return binary(1, 20, multiplyValues);
    if (w === "multiplied" && word("by", 1) && binds(20)) return binary(2, 20, multiplyValues);
    if ((w === "divided" || w === "divide") && binds(20)) return binary(word("by", 1) ? 2 : 1, 20, divideValues);
    if (w === "mod" && binds(20)) return binary(1, 20, modulo);
    const portion = left.kind === "percent" ? left.ratio : left.kind === "number" && left.share ? left.value : undefined;
    if (portion !== undefined && (w === "of" || w === "on" || w === "off") && binds(25)) {
      at += 1;
      const whole = parse(25);
      const share = w === "of" ? portion : w === "on" ? d.add(d.one, portion) : d.sub(d.one, portion);
      return withAmount(whole, d.mul(amountOf(whole), share));
    }
    if (w === "xor" && binds(4)) return bits(1, 4, (x, y) => x ^ y);
    if (w === "to" && word("the", 1) && word("power", 2) && word("of", 3) && binds(40)) return binary(4, 40, raised, 39);
    if ((w === "permutation" || w === "combination") && binds(20)) {
      at += 1;
      return whole(choose(integer(left), integer(parse(20)), w === "combination"));
    }
    if ((w === "permutations" || w === "combinations") && word("of", 1) && binds(20)) {
      at += 2;
      return whole(choose(integer(parse(20)), integer(left), w === "combinations"));
    }
    if ((w === "as" || w === "to" || w === "in" || w === "into") && binds(1)) {
      at += 1;
      return convert(left);
    }
    return null;
  }

  function parse(minBp: number): Value {
    let left = primary();
    for (let next = infix(left, minBp); next !== null; next = infix(left, minBp)) left = next;
    return left;
  }

  let value: Value;
  if (start === undefined) {
    value = parse(0);
  } else {
    // A line that starts with an operator continues from the value above it.
    value = start;
    for (let next = infix(value, 0); next !== null; next = infix(value, 0)) value = next;
    if (value === start) throw new Unreadable("no operator");
  }
  if (at !== tokens.length) throw new Unreadable("left over");
  return value;
}

/** Words the parser reads. Any other word is prose, as `I spent` and `on clothes` are. */
const vocabulary = new Set([
  ...Object.keys(functions),
  ...Object.keys(scaleWords),
  ...["plus", "with", "and", "minus", "subtract", "without", "times", "mul", "multiplied", "divided", "divide", "by", "mod", "xor"],
  ...["to", "the", "power", "of", "permutation", "permutations", "combination", "combinations", "as", "in", "into", "number", "decimal", "dec"],
  ...["half", "square", "cube", "root", "base", "larger", "greater", "smaller", "lesser", "midpoint", "between", "gcd", "lcm", "clamp", "from"],
  ...["remainder", "is", "what", "pi", "e", "°", "degrees", "degree", "on", "off", "a", "percent", "if", "per", "at"],
  ...["after", "before", "ago", "since", "till", "until", "through", "halfway", "fromunix"],
  ...["rounded", "down", "up", "nearest", "dp", "digits", "hex", "hexadecimal", "binary", "octal", "sci", "scientific", "ten", "hundred", "int", "bin", "oct", "fraction", "fractions", "x", "multiplier", "multiple", "random"],
]);
/** Words that can open an expression, so they are never skipped to find a shorter one. */
const openers = new Set([...Object.keys(functions), "fromunix", "half", "square", "cube", "root", "larger", "greater", "smaller", "lesser", "midpoint", "gcd", "lcm", "clamp", "remainder", "pi", "e"]);
/** A line that starts with one of these continues the line above, as Soulver reads it. */
const continuing = new Set(["+", "*", "/", "^", "plus", "minus", "times", "multiplied", "divided"]);
const totals: Readonly<Record<string, "sum" | "average" | "subtotal">> = { sum: "sum", total: "sum", average: "average", avg: "average", subtotal: "subtotal" };

/** What a line asks for, once its Markdown, heading, label, comment and quotes are read as D3 says. */
type Line =
  | { readonly kind: "none" }
  | { readonly kind: "total"; readonly op: "sum" | "average" | "subtotal" }
  | { readonly kind: "expression"; readonly text: string; readonly assign?: { readonly name: string; readonly raw: string; readonly op: "=" | "+=" | "-=" }; readonly wholeTime?: true; readonly pattern?: string }
  | { readonly kind: "difference"; readonly a: Zone; readonly b: Zone }
  /** `time in Chicago`: the place's clock now. */
  | { readonly kind: "place"; readonly zone: Zone }
  /** A custom unit: `1 watermelon = 20 lb` holds the quantity, and `operation = new unit` none. */
  | { readonly kind: "unit"; readonly name: string; readonly text?: string };

function lineOf(raw: string): Line {
  let text = strip(raw);
  if (/^\s*#{1,6}(?:\s|$)/.test(text)) return { kind: "none" };
  const slashes = text.indexOf("//");
  if (slashes >= 0) text = text.slice(0, slashes);
  text = text.replace(/"[^"]*"|“[^”]*”/g, " ");
  // A label needs a colon and a space, so 14:45 stays a time.
  const label = /^[^:]*:\s/.exec(text);
  if (label) text = text.slice(label[0].length);
  const total = totals[text.trim().toLowerCase()];
  if (total !== undefined) return { kind: "total", op: total };
  // Soulver's `time difference between Seattle and Moscow` compares the two clocks now.
  const difference = /^\s*(?:time\s+)?difference between (.+?)\s+(?:and|&)\s+(.+?)\s*$/i.exec(text);
  if (difference) {
    const words = (side: string) => side.toLowerCase().split(/\s+|(?=[+-])|(?<=[+-])/).filter((part) => part !== "");
    const a = zoneNamed(words(difference[1] ?? ""));
    const b = zoneNamed(words(difference[2] ?? ""));
    if (a && b) return { kind: "difference", a: a.zone, b: b.zone };
  }
  // `time in Chicago`, `current time in Tokyo`, `what time is it in Sydney` and `now in Tokyo`.
  const place = /^\s*(?:what\s+time\s+is\s+it|(?:the\s+)?(?:current\s+)?time|now)\s+in\s+(.+?)\s*\??\s*$/i.exec(text);
  if (place) {
    const found = zoneNamed((place[1] ?? "").toLowerCase().split(/\s+|(?=[+-])|(?<=[+-])/).filter((part) => part !== ""));
    if (found) return { kind: "place", zone: found.zone };
  }
  // Soulver's `time to upload 3GB at 10 MB/s` answers in the largest whole time unit.
  const transfer = /^\s*time to (?:upload|download|copy|transfer|send|move)\s+(.+)$/i.exec(text);
  if (transfer) return { kind: "expression", text: transfer[1] ?? "", wholeTime: true };
  // `March 12, 2023 as EEEE, MMM d, yyyy` writes the date in that pattern.
  const pattern = /^(.*\S)\s+as\s+([EMdy][EMdy ,./-]*[EMdy])\s*$/.exec(text);
  if (pattern && /[EMdy]{2}/.test(pattern[2] ?? "")) return { kind: "expression", text: pattern[1] ?? "", pattern: pattern[2] ?? "" };
  // Soulver's custom units, from its units page.
  const defined = /^\s*1\s+([A-Za-z]+)\s*=\s*(.+)$/.exec(text);
  if (defined) return { kind: "unit", name: (defined[1] ?? "").toLowerCase(), text: defined[2] ?? "" };
  const fresh = /^\s*([A-Za-z]+)\s*=\s*new unit\s*$/i.exec(text);
  if (fresh) return { kind: "unit", name: (fresh[1] ?? "").toLowerCase() };
  const assign = /^\s*([A-Za-z][A-Za-z0-9 ]*?)\s*(\+=|-=|=)(?!=)\s*(.+)$/.exec(text);
  if (assign) {
    const name = (assign[1] ?? "").toLowerCase().replace(/\s+/g, " ");
    return { kind: "expression", text: assign[3] ?? "", assign: { name, raw: (assign[1] ?? "").trim(), op: assign[2] === "+=" ? "+=" : assign[2] === "-=" ? "-=" : "=" } };
  }
  return { kind: "expression", text };
}

/** Each declared name, and `prev`, as a value in place of its words, longest name first. */
/** Each map's names as words, longest first, kept while the map is, since a sheet passes the same one from line to line. */
const nameWords = new WeakMap<ReadonlyMap<string, Value>, string[][]>();

function withNames(tokens: readonly Token[], names: ReadonlyMap<string, Value>, prev: Value | undefined): { reads: Read[]; usedPrev: boolean } {
  let known = nameWords.get(names);
  if (known === undefined) {
    known = [...names.keys()].map((name) => name.split(" ")).sort((a, b) => b.length - a.length);
    nameWords.set(names, known);
  }
  const reads: Read[] = [];
  let usedPrev = false;
  for (let at = 0; at < tokens.length; at += 1) {
    const words = known.find((name) => name.every((part, k) => isWord(tokens[at + k], part)));
    const value = words === undefined ? undefined : names.get(words.join(" "));
    if (words !== undefined && value !== undefined) {
      reads.push({ t: "value", value });
      at += words.length - 1;
    } else if (prev !== undefined && isWord(tokens[at], "prev")) {
      reads.push({ t: "value", value: prev });
      usedPrev = true;
    } else {
      const token = tokens[at];
      if (token !== undefined) reads.push(token);
    }
  }
  return { reads, usedPrev };
}

const monthNames = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const weekdayNames = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const monthOf = (w: string): number | undefined => {
  const at = monthNames.findIndex((name) => name === w || (w.length >= 3 && name.startsWith(w) && (w.length === 3 || w === "sept")));
  return at < 0 ? undefined : at + 1;
};
const weekdayOf = (w: string): number | undefined => {
  const at = weekdayNames.findIndex((name) => name === w || (w.length >= 3 && name.startsWith(w)));
  return at < 0 ? undefined : at;
};
const dayIn = (n: Read | undefined, m: number, y: number): number | undefined => {
  if (n?.t !== "num" || !/^\d{1,2}$/.test(n.digits)) return undefined;
  const day = Number(n.digits);
  return day >= 1 && day <= daysInMonth(y, m) ? day : undefined;
};
const yearIn = (n: Read | undefined): number | undefined => (n?.t === "num" && /^\d{4}$/.test(n.digits) ? Number(n.digits) : undefined);
/** A date written without a year is this year's, unless that is more than nine months back, as Soulver reads January 12 in December. */
const yearFor = (m: number, day: number): number => (dayNumber({ y: clock.today.y, m, d: Math.min(day, daysInMonth(clock.today.y, m)) }) < dayNumber(clock.today) - 273 ? clock.today.y + 1 : clock.today.y);

/** Dates written in words or digits, today and its neighbours, weekdays, quarters and holidays, each as one value. */
function withDates(tokens: readonly Read[]): Read[] {
  const out: Read[] = [];
  const date = (c: Civil) => out.push({ t: "value", value: dateValue(c) });
  const wordsFrom = (start: number) => tokens.slice(start, start + 3).map((read) => (read.t === "word" ? read.w : read.t === "op" ? read.o : read.t === "num" ? read.digits : ""));
  // A place is a zone only beside a time: right after a clock, or after `in` or `to` on a line with one.
  const hasClock = tokens.some((read) => read.t === "clock");
  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at];
    if (token === undefined) continue;
    if (token.t === "clock") {
      const place = zoneNamed(wordsFrom(at + 1));
      out.push({ t: "value", value: timeAt(place?.zone ?? clock.zone, token.h, token.m) });
      at += place?.length ?? 0;
      continue;
    }
    if (hasClock && token.t === "word" && (token.w === "in" || token.w === "to")) {
      out.push(token);
      const place = zoneNamed(wordsFrom(at + 1));
      if (place) {
        out.push({ t: "zone", zone: place.zone });
        at += place.length;
      } else if (tokens[at + 1]?.t === "word") {
        // A time asked for in a place Margin does not know answers nothing, not the time here.
        out.push({ t: "op", o: "?", spaced: false });
      }
      continue;
    }
    if (token.t === "date") {
      const [m, day] = token.iso || clock.locale === "en_US" ? [token.a, token.b] : [token.b, token.a];
      if (m >= 1 && m <= 12 && day >= 1 && day <= daysInMonth(token.y, m)) {
        date({ y: token.y, m, d: day });
        continue;
      }
      throw new Unreadable("no such date");
    }
    // 10 June, 12 February 2020
    const after = tokens[at + 1];
    const monthAfter = after?.t === "word" ? monthOf(after.w) : undefined;
    if (token.t === "num" && monthAfter !== undefined) {
      const y = yearIn(tokens[at + 2]);
      const day = dayIn(token, monthAfter, y ?? clock.today.y);
      if (day !== undefined) {
        date({ y: y ?? yearFor(monthAfter, day), m: monthAfter, d: day });
        at += y === undefined ? 1 : 2;
        continue;
      }
    }
    if (token.t !== "word") {
      out.push(token);
      continue;
    }
    const w = token.w;
    const m = monthOf(w);
    if (m !== undefined) {
      // February 2020 is the whole month.
      const wholeYear = yearIn(after);
      if (wholeYear !== undefined) {
        out.push({ t: "value", value: spanValue({ y: wholeYear, m, d: 1 }, addMonths({ y: wholeYear, m, d: 1 }, 1)) });
        at += 1;
        continue;
      }
      // June 12, April 1, 2019, January 31 2020
      const comma = tokens[at + 2]?.t === "op" && (tokens[at + 2] as { o: string }).o === ",";
      const y = yearIn(tokens[at + (comma ? 3 : 2)]);
      const day = dayIn(after, m, y ?? clock.today.y);
      if (day !== undefined) {
        date({ y: y ?? yearFor(m, day), m, d: day });
        at += y === undefined ? 1 : comma ? 3 : 2;
        continue;
      }
    }
    const relative: Readonly<Record<string, number>> = { today: 0, now: 0, yesterday: -1, tomorrow: 1 };
    const shift = relative[w];
    if (shift !== undefined) {
      date(addDays(clock.today, shift));
      continue;
    }
    const day = after?.t === "word" ? weekdayOf(after.w) : undefined;
    if ((w === "next" || w === "last") && day !== undefined) {
      const ahead = (day - weekday(clock.today) + 7) % 7 || 7;
      date(addDays(clock.today, w === "next" ? ahead : ahead - 7 === 0 ? -7 : ahead - 7));
      at += 1;
      continue;
    }
    if (w === "easter" || w === "christmas") {
      const y = yearIn(after);
      const holiday = (year: number) => (w === "easter" ? easter(year) : { y: year, m: 12, d: 25 });
      const chosen = y ?? (compareCivil(holiday(clock.today.y), clock.today) < 0 ? clock.today.y + 1 : clock.today.y);
      date(holiday(chosen));
      if (y !== undefined) at += 1;
      continue;
    }
    const quarter = /^q([1-4])$/.exec(w);
    if (quarter) {
      const first: Civil = { y: clock.today.y, m: (Number(quarter[1]) - 1) * 3 + 1, d: 1 };
      out.push({ t: "value", value: spanValue(first, addMonths(first, 3)) });
      continue;
    }
    out.push(token);
  }
  return out;
}

/** A word the parser reads, a unit, or a word that builds one. */
const known = (token: { readonly w: string; readonly raw: string }): boolean =>
  vocabulary.has(token.w) || unitNamed(token.raw, css) !== undefined || ["sq", "square", "cu", "cubic", "cb", "cast"].includes(token.w);

/** Tokens with prose taken out: a parenthesis that holds a word Margin does not read, such words, and stray marks. */
function withoutProse(tokens: readonly Read[]): Read[] {
  const out: Read[] = [];
  let dropped = false;
  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at];
    if (token === undefined || token.t === "mark") continue;
    // `for` applies a rate only before a time, as `for a year`, so `$19 for breakfast` keeps it prose.
    if (token.t === "word" && token.w === "for") {
      const next = tokens[at + 1];
      const unit = tokens[at + 2];
      if ((next?.t === "num" || (next?.t === "word" && next.w === "a")) && unit?.t === "word" && unitNamed(unit.raw, css) !== undefined) out.push(token);
      continue;
    }
    if (token.t === "word" && !known(token)) {
      dropped = true;
      continue;
    }
    // A unit word right after prose or `the` is prose too, as `week` in `for the week`.
    const after = dropped;
    dropped = false;
    if (token.t === "word" && !vocabulary.has(token.w) && unitNamed(token.raw, css) !== undefined) {
      const before = out.at(-1);
      const the = before?.t === "word" && before.w === "the";
      if (the) out.pop();
      if (after || the) {
        dropped = true;
        continue;
      }
    }
    // An ordinal counts only after `nearest`; a date has already read its own.
    if (token.t === "num" && token.ordinal && !(out.at(-1)?.t === "word" && (out.at(-1) as { w: string }).w === "nearest")) continue;
    if (token.t === "op" && token.o === "(") {
      const close = tokens.findIndex((other, k) => k > at && other.t === "op" && other.o === ")");
      const inside = close < 0 ? [] : tokens.slice(at + 1, close);
      const before = out.at(-1);
      const call = before?.t === "word" && before.w in functions;
      if (!call && inside.some((other) => other.t === "word" && !known(other))) {
        at = close;
        continue;
      }
    }
    out.push(token);
  }
  return out;
}

/** A line's expression, with words left over at its end read as prose. */
function readTokens(sentence: readonly Read[], start?: Value): Value {
  if (start === undefined) {
    // A sentence can fit only when every literal word of it is on the line, which rules most out before fit backtracks.
    const present = new Set(sentence.map((token) => (token.t === "word" ? token.w : token.t === "op" ? token.o : "")));
    for (const [pattern, make] of sentences) {
      if (!pattern.every((part) => part === "$" || present.has(part))) continue;
      const slots = fit(pattern, 0, sentence, 0);
      if (!slots) continue;
      // A sentence whose slots do not read gives way, as `midpoint between March 12 and April 5` fits `$ between $ and $`.
      try {
        return make(slots.map((slot) => expression(slot)));
      } catch (error) {
        if (!(error instanceof Unreadable)) throw error;
      }
    }
  }
  // Only a sentence such as `if 5% is $10, what is 20%` reads a comma, so in an expression one is prose, as in `heating, water and internet come to`.
  const tokens = sentence.filter((token) => token.t !== "op" || token.o !== ",");
  let end = tokens.length;
  // A unit at the end is part of the expression, never prose, so `5 km + 3 kg` does not read as 5 km + 3.
  const prose = (token: Read | undefined) => token?.t === "word" && unitNamed(token.raw, css) === undefined && !formats.has(token.w);
  while (end > 0 && prose(tokens[end - 1])) {
    try {
      return expression(tokens.slice(0, end), start);
    } catch (error) {
      if (!(error instanceof Unreadable)) throw error;
    }
    end -= 1;
  }
  return expression(tokens.slice(0, end), start);
}

/** The sum of answers as an answer shows it, for the footer's total, or undefined when they do not add, as 5 km and 3 kg. */
export function totalOf(values: readonly Value[], env: Env): string | undefined {
  const [first, ...rest] = values;
  if (first === undefined) return undefined;
  try {
    return shown(rest.reduce((sum, value) => addValues(sum, value, 1), first), env);
  } catch (error) {
    if (error instanceof Unreadable || error instanceof NoRate) return undefined;
    throw error;
  }
}

/** The number an answer holds, without separators, units, notation or a base, for Copy Unformatted Answer. */
export function plainOf(value: Value, env: Env): string {
  const amount = value.kind === "money" ? value.amount : value.kind === "percent" ? d.mul(value.ratio, d.fromInt(100n)) : value.kind === "number" ? value.value : undefined;
  if (amount === undefined) return shown(value, env);
  return d.decimalText(d.round(amount, 10, "half-up")).replace(".", (env.marks ?? marksOf(env.locale)).decimal);
}

/** The value of an expression line, or null. A leading word that cannot open an expression, such as `is`, is skipped. */
function read(tokens: readonly Read[], start?: Value): Value | null {
  for (let at = 0; at < tokens.length; at += 1) {
    try {
      return readTokens(tokens.slice(at), at === 0 ? start : undefined);
    } catch (error) {
      if (!(error instanceof Unreadable)) throw error;
    }
    const first = tokens[at];
    const comma = first?.t === "op" && first.o === ",";
    if (start !== undefined || (first?.t !== "word" && !comma) || (first.t === "word" && openers.has(first.w))) return null;
  }
  return null;
}

function shown(value: Value, env: Env, declared = false): string {
  if (value.kind === "time") {
    const wall = wallAt(value.zone, value.at);
    const day: Civil = { y: wall.y, m: wall.m, d: wall.d };
    return compareCivil(day, value.read) === 0 ? clockText(wall, clock.locale) : `${formatCivil(day, clock.today, clock.locale)}${dateTimeJoin(clock.locale)}${clockText(wall, clock.locale)}`;
  }
  if (value.kind === "duration") return durationText(value.seconds);
  if (value.kind === "date") return formatCivil(value.date, clock.today, clock.locale);
  if (value.kind === "span") return spanText(span(value.from, value.inclusive ? addDays(value.to, 1) : value.to));
  if (value.kind === "percent") return formatPercent(value.ratio);
  if (value.kind === "number" && value.fraction) return formatFraction(value.value);
  if (value.kind === "number" && value.times) return `${formatNumber(value.value, false, env.format)}x`;
  if (value.kind === "number" && value.over !== undefined) return formatOver(value.value, value.over);
  if (value.kind === "number" && value.odds !== undefined) return `${formatNumber(value.odds, false, env.format)}/${formatNumber(exact(d.div(value.odds, value.value)), false, env.format)}`;
  if (value.kind === "number" && value.radix !== undefined) {
    const whole = d.toBigInt(value.value);
    return `${whole < 0n ? "-" : ""}${{ 16: "0x", 8: "0o", 2: "0b" }[value.radix]}${(whole < 0n ? -whole : whole).toString(value.radix)}`;
  }
  if (value.kind === "number" && value.unit) return formatQuantity(value.value, value.unit, value.sci);
  if (value.kind === "number" && value.sci) return formatScientific(value.value);
  return value.kind === "money" ? formatMoney(value.amount, value.currency, value.written, env.format, declared, value.per, value.rounded) : formatNumber(value.value, value.written, env.format);
}

/** A time in the largest unit that keeps it at one or more, as 300 seconds is 5 minutes. */
function wholeTime(value: Value): Value {
  const unit = unitOf(value);
  if (unit === undefined || !sameDims(unit.dims, { time: 1 })) return value;
  for (const name of ["year", "week", "day", "hour", "minute", "second"]) {
    const target = unitNamed(name, css);
    if (target === undefined) continue;
    const moved = convertTo(value, target);
    if (d.compare(amountOf(moved), d.one) >= 0) return moved;
  }
  return value;
}

const valueOf = (result: LineResult | undefined): Value | undefined => (result === undefined || result.kind === "none" || (result.kind === "assign" && result.rate) ? undefined : result.value);

/**
 * Each line's result. Names flow through the scopes from top to bottom and a `---` line forgets them.
 * Lines outside every scope, and lines Margin cannot read, show no answer.
 */
export function evaluate(lines: readonly string[], scopes: readonly Scope[], env: Env): LineResult[] {
  return [...run(lines, scopes, env).results];
}

/** What the lines above a scope's line declared and set: names, rates, CSS sizes and custom units. */
interface Before {
  readonly names: ReadonlyMap<string, Value>;
  readonly rates: ReadonlyMap<string, Decimal>;
  readonly css: Css;
  readonly units: ReadonlyMap<string, Unit>;
}

/** One evaluation of a note, kept so the next can start again at the first line an edit changed. */
export interface Run {
  readonly lines: readonly string[];
  readonly results: readonly LineResult[];
  readonly before: readonly (Before | undefined)[];
  readonly key: string;
  readonly scopes: readonly Scope[];
  readonly defined: ReadonlyMap<string, Value>;
}

/** A blank line, `---` or a heading, which ends the lines a total adds and a `prev` reads. */
const blockEdge = (raw: string): boolean => {
  const trimmed = raw.trim();
  return trimmed === "" || trimmed === "---" || /^#{1,6}(?:\s|$)/.test(strip(trimmed));
};

/** A line that declares nothing and sets nothing, so the lines below read it only through `prev` or a total. */
const plainLine = (raw: string): boolean => {
  if (blockEdge(raw)) return false;
  const line = lineOf(raw);
  return line.kind === "none" || line.kind === "total" || line.kind === "difference" || line.kind === "place" || (line.kind === "expression" && line.assign === undefined);
};

/** Whether a line may read the one above it, through `prev` or by starting with an operator, read wide so no reader is missed. */
const readsAbove = (raw: string): boolean => /\bprev\b/i.test(raw) || /^\s*(?:[-+*/^×÷−–]|(?:plus|minus|times|multiplied|divided)\b)/i.test(strip(raw));

/**
 * The one line an edit changed when it changed one plain line and kept the line count and the
 * scopes, so only that line, the lines that read it through `prev` and the totals below it need
 * reading again.
 */
function quickLine(before: Run, lines: readonly string[], scopes: readonly Scope[]): number | undefined {
  const old = before.lines;
  if (old.length !== lines.length || JSON.stringify(before.scopes) !== JSON.stringify(scopes)) return undefined;
  let line = 0;
  while (line < lines.length && lines[line] === old[line]) line += 1;
  if (line === lines.length) return undefined;
  for (let other = line + 1; other < lines.length; other += 1) if (lines[other] !== old[other]) return undefined;
  return before.before[line] !== undefined && plainLine(old[line] ?? "") && plainLine(lines[line] ?? "") ? line : undefined;
}

/**
 * Every line's result. With `previous`, an earlier run of the same note whose lines above `from`
 * are unchanged, it keeps those lines' results and starts again from the state before the nearest
 * scope line at or above `from`, since a line reads only what is above it. A change to the
 * settings or to the minute on the clock reads the whole note again, as the finest answer that
 * reads the clock, a place's time, shows minutes.
 */
export function run(lines: readonly string[], scopes: readonly Scope[], env: Env, previous?: { readonly run: Run; readonly from: number }): Run {
  const here = env.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const now = env.now ?? Date.now();
  clock = { today: todayIn(now, here), locale: env.locale, now, zone: { iana: here } };
  region = env.marks ?? marksOf(env.locale);
  setMarks(region);
  rates = new Map();
  const given = env.rates;
  snapshot = given === undefined ? undefined : new Map(Object.entries(given.rates).flatMap(([code, rate]) => {
    const amount = d.parseDecimal(rate);
    return amount === null ? [] : [[`${given.base}>${code}`, amount] as const];
  }));
  snapshotDate = given?.date ?? "";
  draw = env.random ?? Math.random;
  const sorted = [...scopes].sort((a, b) => a.from - b.from);
  const key = JSON.stringify([env.locale, here, env.marks, env.format, env.definitions, given?.date, Math.floor(now / 60_000)]);
  const quick = previous !== undefined && previous.run.key === key ? quickLine(previous.run, lines, sorted) : undefined;
  if (previous !== undefined && quick !== undefined) return sheet(lines, sorted, env, new Map(), previous.run.defined, key, undefined, { line: quick, run: previous.run }).run;
  // Whether a line above `from` sits in a scope depends only on the lines above it, which the edit left alone.
  if (previous !== undefined && previous.run.key === key) {
    let start = Math.min(previous.from, lines.length);
    while (start >= 0 && previous.run.before[start] === undefined) start -= 1;
    const state = previous.run.before[start];
    if (state !== undefined) {
      rates = state.rates;
      css = state.css;
      useCustomUnits(state.units);
      return sheet(lines, sorted, env, state.names, previous.run.defined, key, { from: start, run: previous.run }).run;
    }
  }
  css = defaultCss;
  rates = new Map();
  clearCustomUnits();
  let defined: ReadonlyMap<string, Value> = new Map();
  if (env.definitions !== undefined) {
    const own = env.definitions.split(/\r?\n/);
    defined = sheet(own, [{ from: 0, to: own.length, kind: "note" }], env, new Map(), new Map(), key).names;
  }
  return sheet(lines, sorted, env, new Map(), defined, key).run;
}

/**
 * One note's lines in its scopes. `names` takes the note's declarations, and `defined` holds the
 * definitions note's, which the note's own override and a `---` line keeps.
 */
function sheet(
  lines: readonly string[],
  scopes: readonly Scope[],
  env: Env,
  start: ReadonlyMap<string, Value>,
  defined: ReadonlyMap<string, Value>,
  key: string,
  resume?: { readonly from: number; readonly run: Run },
  quick?: { readonly line: number; readonly run: Run },
): { readonly run: Run; readonly names: ReadonlyMap<string, Value> } {
  let names = start;
  /** The sizes to put back after a line that set its own density. */
  let lineCss: Css | null = null;
  const results: LineResult[] = quick !== undefined ? [...quick.run.results] : lines.map((_, index) => (resume !== undefined && index < resume.from ? (resume.run.results[index] ?? { kind: "none" }) : { kind: "none" }));
  const before: (Before | undefined)[] = quick !== undefined ? [...quick.run.before] : resume === undefined ? [] : resume.run.before.slice(0, resume.from);
  // The names a line reads, built again only after a declaration or a `---` changes them, and never changed after.
  let snapshot: ReadonlyMap<string, Value> | null = null;
  const known = () => (snapshot ??= new Map([...defined, ...names]));

  /** The answers above `index` back to a blank line, a heading, `---`, an earlier total or the scope's start. */
  function above(index: number, from: number): number[] {
    const over: number[] = [];
    for (let at = index - 1; at >= from; at -= 1) {
      const raw = (lines[at] ?? "").trim();
      const result = results[at];
      if (raw === "" || raw === "---" || /^#{1,6}(?:\s|$)/.test(strip(raw)) || result?.kind === "aggregate") break;
      if (valueOf(result) !== undefined) over.unshift(at);
    }
    return over;
  }

  function lineResult(index: number, from: number): LineResult {
    const raw = lines[index] ?? "";
    if (raw.trim() === "---") {
      names = new Map();
      snapshot = null;
      return { kind: "none" };
    }
    const line = lineOf(raw);
    if (line.kind === "none") return line;
    if (line.kind === "place") {
      const wall = wallAt(line.zone, clock.now);
      const value: Value = { kind: "time", at: clock.now, zone: line.zone, read: { y: wall.y, m: wall.m, d: wall.d }, written: false };
      return { kind: "answer", value, shown: shown(value, env), uses: [] };
    }
    if (line.kind === "difference") {
      const value: Value = { kind: "duration", seconds: Math.abs(offsetAt(line.a, clock.now) - offsetAt(line.b, clock.now)) * 60, written: false };
      return { kind: "answer", value, shown: shown(value, env), uses: [] };
    }
    // A custom unit's line defines it for the lines below and shows no answer, as Soulver's units page shows none.
    if (line.kind === "unit") {
      if (line.text === undefined) {
        addCustomUnit(line.name, { dims: { [`unit:${line.name}`]: 1 }, factor: d.one });
        return { kind: "none" };
      }
      try {
        const value = read(withoutProse(withDates(withNames(withCurrencies(lex(line.text, region)), known(), undefined).reads)));
        const unit = value === null ? undefined : unitOf(value);
        if (value !== null && unit !== undefined && !isBare(value)) addCustomUnit(line.name, { dims: unit.dims, factor: baseOf(amountOf(value), unit) });
      } catch (error) {
        if (!(error instanceof Unreadable)) throw error;
      }
      return { kind: "none" };
    }
    const prevAt = index - 1 >= from ? index - 1 : -1;
    const prev = valueOf(results[prevAt]);
    lineRates = new Map();
    usedSnapshot = false;
    const dated = () => (usedSnapshot ? { asOf: snapshotDate } : {});
    try {
      if (line.kind === "total") {
        const over = above(index, from);
        const values = over.map((at) => valueOf(results[at])).filter((value): value is Value => value !== undefined);
        const first = values[0];
        if (first === undefined) return { kind: "none" };
        const sum = values.slice(1).reduce((total, value) => addValues(total, value, 1), first);
        const value = line.op === "average" ? withAmount(sum, exact(d.div(amountOf(sum), d.fromInt(BigInt(values.length))))) : sum;
        return { kind: "aggregate", op: line.op, value, shown: shown(value, env), over, ...dated() };
      }
      // `at 326 ppi` sets the screen density for this line alone.
      const density = /\s+at\s+(\d+(?:\.\d+)?)\s*ppi\b/i.exec(line.text);
      if (density) {
        lineCss = css;
        css = { ...css, ppi: exact(d.parseDecimal(density[1] ?? "")) };
      }
      const tokens = withoutLineRate(withCurrencies(lex(density ? line.text.replace(density[0], "") : line.text, region)));
      const first = tokens[0];
      const continues = line.assign === undefined && first !== undefined && ((first.t === "op" && continuing.has(first.o)) || (first.t === "word" && continuing.has(first.w)));
      if (continues && prev === undefined) return { kind: "none" };
      const { reads, usedPrev } = withNames(tokens, known(), prev);
      let value = read(withoutProse(withDates(reads)), continues ? prev : undefined);
      // A unit with nothing to measure, as `week` left after prose drops away, is no answer.
      if (value === null || isBare(value)) return { kind: "none" };
      if (line.wholeTime) value = wholeTime(value);
      if (line.pattern !== undefined) {
        if (value.kind !== "date") return { kind: "none" };
        return { kind: "answer", value, shown: formatPattern(value.date, line.pattern, clock.locale), uses: [] };
      }
      const uses = usedPrev || continues ? [prevAt] : [];
      if (line.assign === undefined) return { kind: "answer", value, shown: shown(value, env), uses, ...dated() };
      const { name, raw: written, op } = line.assign;
      // `EUR = 1.09 USD` sets a rate for the lines below, and is no amount of its own.
      const code = currencyOf(written, true);
      if (op === "=" && code !== undefined && value.kind === "money" && value.currency !== code) {
        const next = new Map(rates);
        next.delete(`${value.currency}>${code}`);
        rates = next.set(`${code}>${value.currency}`, value.amount);
        // A rate shows its currency's places, or more when it was written with more, as $1.10 or $0.0067.
        const places = Math.max(value.amount.s, currencyPlaces(value.currency));
        return { kind: "assign", name, value, shown: shown({ ...value, rounded: places }, env), rate: true };
      }
      // `em = 20px` and `ppi = 326` set CSS sizes for the lines below, as Numi's do.
      if (name === "em" || name === "ppi") {
        const px = unitNamed("px", css);
        if (name === "em" && px !== undefined) css = { ...css, emPx: amountOf(convertTo(value, px)) };
        if (name === "ppi") css = { ...css, ppi: amountOf(value) };
        return { kind: "assign", name, value, shown: shown(value, env, true) };
      }
      if (op !== "=") {
        const held = names.get(name) ?? defined.get(name);
        if (held === undefined) return { kind: "none" };
        value = addValues(held, value, op === "+=" ? 1 : -1);
      }
      names = new Map(names).set(name, value);
      snapshot = null;
      return { kind: "assign", name, value, shown: shown(value, env, true), ...dated() };
    } catch (error) {
      if (error instanceof Unreadable) return { kind: "none" };
      if (error instanceof NoRate) return { kind: "none", reason: error.message };
      throw error;
    }
  }

  // One plain line changed: read it again, then a line below only when it reads one read again
  // through `prev`, or when it is a total and a line above it was read again since the last total.
  let restart: number | undefined;
  if (quick !== undefined) {
    const reread = new Set<number>();
    lines: for (const scope of scopes) {
      let pending = false;
      for (let index = Math.max(scope.from, quick.line); index < Math.min(scope.to, lines.length); index += 1) {
        const raw = lines[index] ?? "";
        const total: boolean = pending && lineOf(raw).kind === "total";
        if (index !== quick.line && !total && !(reread.has(index - 1) && readsAbove(raw))) continue;
        // A reader that declares or sets something changes what every line below it reads.
        if (index !== quick.line && !plainLine(raw)) {
          restart = index;
          break lines;
        }
        const state = quick.run.before[index];
        if (state !== undefined) {
          names = state.names;
          snapshot = null;
          rates = state.rates;
          css = state.css;
          useCustomUnits(state.units);
        }
        results[index] = lineResult(index, scope.from);
        reread.add(index);
        // A later total stops at a total that answered, so when this one answered before and after,
        // only its own readers follow it.
        pending = !total || quick.run.results[index]?.kind !== "aggregate" || results[index]?.kind !== "aggregate";
        if (lineCss !== null) {
          css = lineCss;
          lineCss = null;
        }
      }
    }
    // A restart follows a line read again that declares nothing, so the state it left is the one the restart starts from.
    if (restart === undefined) return { run: { lines, results, before, key, scopes, defined }, names };
  }
  for (const scope of scopes) {
    for (let index = Math.max(scope.from, restart ?? resume?.from ?? 0); index < Math.min(scope.to, lines.length); index += 1) {
      before[index] = { names, rates, css, units: customUnits() };
      results[index] = lineResult(index, scope.from);
      if (lineCss !== null) {
        css = lineCss;
        lineCss = null;
      }
    }
  }
  return { run: { lines, results, before, key, scopes, defined }, names };
}

/** The names declared above `line` in the scopes, after the last `---`, for the completion list. */
export function namesAbove(lines: readonly string[], scopes: readonly Scope[], line: number): string[] {
  const names = new Set<string>();
  for (const scope of [...scopes].sort((a, b) => a.from - b.from)) {
    for (let index = scope.from; index < Math.min(scope.to, line, lines.length); index += 1) {
      const raw = lines[index] ?? "";
      if (raw.trim() === "---") names.clear();
      const read = lineOf(raw);
      if (read.kind === "expression" && read.assign !== undefined) names.add(read.assign.name);
    }
  }
  return [...names];
}
