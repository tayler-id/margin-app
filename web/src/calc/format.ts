import { decimalText, div, fromInt, isInteger, mul, round, toBigInt, toNumber, type Decimal } from "./decimal";
import type { Unit } from "./units";

const signs: Readonly<Record<string, string>> = { USD: "$", EUR: "€", GBP: "£", RUB: "₽", JPY: "¥", INR: "₹", KRW: "₩", TRY: "₺", UAH: "₴", ILS: "₪" };
const symbols = ["", "k", "M", "G", "T"];

/** An answer shows up to 10 decimal places, as Soulver's do. */
const places = 10;

/** The marks the region writes, set for each evaluation. */
let marks = { group: ",", decimal: "." };
export function setMarks(next: { readonly group: string; readonly decimal: string }): void {
  marks = { group: next.group, decimal: next.decimal };
}

function grouped(text: string): string {
  const negative = text.startsWith("-");
  const [whole = "", fraction] = (negative ? text.slice(1) : text).split(".");
  return `${negative ? "-" : ""}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, marks.group)}${fraction === undefined ? "" : `${marks.decimal}${fraction}`}`;
}

function fixed(value: Decimal, count: number): string {
  const [whole = "", fraction = ""] = decimalText(round(value, count, "half-up")).split(".");
  return count > 0 ? `${whole}.${fraction.padEnd(count, "0")}` : whole;
}

/** The power of ten of a value's leading digit, as 3 for 5,300 and -2 for 0.012. */
const exponentOf = (value: Decimal): number => (value.m < 0n ? -value.m : value.m).toString().length - 1 - value.s;

/**
 * A value as a mantissa from 1 up to 10 with up to `digits` significant digits, and its power of
 * ten, worked out on the decimal's own digits, since a double holds nothing past about 1.8e308.
 */
function scientificOf(value: Decimal, digits: number): { readonly mantissa: Decimal; readonly exponent: number } {
  const rounded = round(value, digits - 1 - exponentOf(value), "half-up");
  const exponent = exponentOf(rounded);
  const mantissa = exponent >= 0 ? (div(rounded, fromInt(10n ** BigInt(exponent))) ?? rounded) : mul(rounded, fromInt(10n ** BigInt(-exponent)));
  return { mantissa, exponent };
}

const marked = (value: Decimal) => decimalText(value).replace(".", marks.decimal);

/** Large-number notation with up to four significant digits, as `3.406G`. */
function notation(value: Decimal): string {
  const { mantissa, exponent } = scientificOf(value, 4);
  const k = Math.floor(exponent / 3);
  // Past T there is no symbol, so the answer turns to scientific notation, as 2^100 is 1.268e30.
  if (k >= symbols.length) return `${marked(mantissa)}e${exponent}`;
  return `${marked(mul(mantissa, fromInt(10n ** BigInt(exponent - 3 * k))))}${symbols[k] ?? ""}`;
}

/**
 * Whether an answer shows in notation. Soulver's pages show 300k, 3.3M and 3.406G but 1,002,000 in
 * full, and keep the notation a line wrote, as `$386.8M`. This rule fits every published row:
 * from 10⁹, from 10⁵ when the value has two significant digits or fewer, or when the line wrote a scale.
 */
function wantsNotation(value: Decimal, written: boolean): boolean {
  const x = Math.abs(toNumber(value));
  if (written) return x >= 1000;
  if (x >= 1e9) return true;
  if (x < 1e5 || !isInteger(value)) return false;
  return toBigInt(value).toString().replace(/^-/, "").replace(/0+$/, "").length <= 2;
}

export interface Shape {
  readonly notation: boolean;
  /** Settings' decimal places for every answer, 10 when unset. */
  readonly places?: number;
}

export function formatNumber(value: Decimal, written: boolean, shape: Shape): string {
  if (shape.notation && wantsNotation(value, written)) return notation(value);
  return grouped(decimalText(round(value, shape.places ?? places, "half-up")));
}

/** A number as the nearest fraction with a denominator up to a million, reduced, as 1/5 or -1/4; one with none close writes as a decimal. */
export function formatFraction(value: Decimal): string {
  const x = toNumber(value);
  const sign = x < 0 ? "-" : "";
  const target = Math.abs(x);
  // Continued fractions give the best fraction for each size of denominator.
  let [p0, q0, p1, q1] = [0, 1, 1, 0];
  let rest = target;
  for (let step = 0; step < 40; step += 1) {
    const whole = Math.floor(rest);
    [p0, q0, p1, q1] = [p1, q1, whole * p1 + p0, whole * q1 + q0];
    if (q1 > 1_000_000) break;
    if (Math.abs(target - p1 / q1) < 1e-9) return q1 === 1 ? `${sign}${grouped(String(p1))}` : `${sign}${p1}/${q1}`;
    if (rest - whole < 1e-12) break;
    rest = 1 / (rest - whole);
  }
  return grouped(decimalText(round(value, places, "half-up")));
}

/** A number in parts of `over`, whole units first, as 3 6/32 or 9/16, the way a rounding to that part reads. */
export function formatOver(value: Decimal, over: number): string {
  const parts = toBigInt(round(mul(value, fromInt(BigInt(over))), 0, "half-up"));
  const sign = parts < 0n ? "-" : "";
  const whole = (parts < 0n ? -parts : parts) / BigInt(over);
  const left = (parts < 0n ? -parts : parts) % BigInt(over);
  if (left === 0n) return `${sign}${grouped(String(whole))}`;
  return whole === 0n ? `${sign}${left}/${over}` : `${sign}${grouped(String(whole))} ${left}/${over}`;
}

/** A number in scientific notation, as 5.3e3. */
export function formatScientific(value: Decimal): string {
  if (value.m === 0n) return "0";
  const { mantissa, exponent } = scientificOf(value, 10);
  return `${marked(mantissa)}e${exponent}`;
}

/** Money rounds to two places, except where a line declares it, which Soulver shows as held. */
/** Money to two places, or to the places a rounding asked for, as `$490 rounded to nearest hundred` is $500. */
export function formatMoney(amount: Decimal, currency: string, written: boolean, shape: Shape, declared = false, per?: Unit, rounded?: number): string {
  const sign = signs[currency] ?? `${currency} `;
  const rate = per === undefined ? "" : `/${per.label}`;
  // A minus goes before the symbol, as -$5.00, and only when the amount shown is not zero.
  const signed = (text: string) => (text.startsWith("-") ? `-${sign}${text.slice(1)}${rate}` : `${sign}${text}${rate}`);
  if (shape.notation && written && wantsNotation(amount, true)) return signed(notation(amount));
  if (declared) return signed(grouped(decimalText(round(amount, places, "half-up"))));
  return signed(grouped(fixed(amount, rounded ?? currencyPlaces(currency))));
}

/** The decimal places a currency writes, from WebKit's currency data, as 0 for JPY and 3 for KWD. */
const placesByCurrency = new Map<string, number>();

export function currencyPlaces(currency: string): number {
  let found = placesByCurrency.get(currency);
  if (found === undefined) {
    try {
      found = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
      found = 2;
    }
    placesByCurrency.set(currency, found);
  }
  return found;
}

/** A percent to 10 places, as 71.4285714286%. */
export function formatPercent(ratio: Decimal): string {
  return `${grouped(decimalText(round(mul(ratio, fromInt(100n)), places, "half-up")))}%`;
}

/** An amount with a unit, to two places as Soulver's unit answers show, with a time unit named in full. */
export function formatQuantity(amount: Decimal, unit: Unit, sci = false): string {
  if (unit.pace) {
    const seconds = Math.round(toNumber(amount) * 60);
    const two = (n: number) => String(n).padStart(2, "0");
    return `${two(Math.floor(seconds / 60))}:${two(seconds % 60)}${unit.label}`;
  }
  const rounded = decimalText(round(amount, 2, "half-up"));
  const text = sci ? formatScientific(amount) : grouped(rounded);
  if (unit.label.startsWith("/")) return `${text}${unit.label}`;
  const label = unit.plural !== undefined && rounded !== "1" ? unit.plural : unit.label;
  return label === "°" ? `${text}°` : `${text} ${label}`;
}
