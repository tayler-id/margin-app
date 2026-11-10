import * as d from "./decimal";
import type { Decimal } from "./decimal";

/** The base dimensions: meters, kilograms, seconds, radians, bits and kelvin, and a kind of its own for each `name = new unit`. */
export type Dim = "length" | "mass" | "time" | "angle" | "data" | "temperature" | `unit:${string}`;
export type Dims = Readonly<Partial<Record<Dim, number>>>;

export interface Unit {
  readonly dims: Dims;
  /** Size in base units. A temperature also has an offset: base = (value + offset) × factor. */
  readonly factor: Decimal;
  readonly offset?: Decimal;
  /** The symbol an answer shows, or a time unit's name, singular and plural. */
  readonly label: string;
  readonly plural?: string;
  /** A rate's two sides, as km over hour in km/h, so a rate times its period cancels. */
  readonly over?: { readonly top?: Unit; readonly bottom: Unit };
  /** Minutes per unit of length, shown as 05:00/km. */
  readonly pace?: boolean;
}

/** CSS sizes the note can set with `ppi = 326` and `em = 20px`, 96 and 16 px until it does. */
export interface Css {
  readonly ppi: Decimal;
  readonly emPx: Decimal;
}

export const defaultCss: Css = { ppi: d.fromInt(96n), emPx: d.fromInt(16n) };

const dec = (text: string): Decimal => d.parseDecimal(text) ?? d.zero;
const ratio = (top: string, bottom: string): Decimal => d.div(dec(top), dec(bottom)) ?? d.zero;
const unit = (dims: Dims, factor: Decimal, label: string, plural?: string, offset?: Decimal): Unit => ({ dims, factor, label, ...(plural === undefined ? {} : { plural }), ...(offset === undefined ? {} : { offset }) });

const length = (factor: Decimal, label: string) => unit({ length: 1 }, factor, label);
const mass = (factor: Decimal, label: string) => unit({ mass: 1 }, factor, label);
const time = (seconds: string, singular: string, plural: string) => unit({ time: 1 }, dec(seconds), singular, plural);
const yearSeconds = "31556952"; // 365.2425 days, as Soulver's rate answers count a year

const celsius = unit({ temperature: 1 }, d.one, "°C", undefined, dec("273.15"));
const fahrenheit = unit({ temperature: 1 }, ratio("5", "9"), "°F", undefined, dec("459.67"));

/** Units by every name Margin reads, lowercased. Case-sensitive symbols are in `exactly`. */
const named: Readonly<Record<string, Unit>> = (() => {
  const table: Record<string, Unit> = {};
  const add = (names: string, made: Unit) => {
    for (const name of names.split(" ")) table[name] = made;
  };
  add("mm millimeter millimeters millimetre millimetres", length(dec("0.001"), "mm"));
  add("cm centimeter centimeters centimetre centimetres", length(dec("0.01"), "cm"));
  add("m meter meters metre metres", length(d.one, "m"));
  add("km kilometer kilometers kilometre kilometres", length(dec("1000"), "km"));
  add("inch inches", length(dec("0.0254"), "in"));
  add("ft foot feet", length(dec("0.3048"), "ft"));
  add("yd yard yards", length(dec("0.9144"), "yd"));
  add("mi mile miles", length(dec("1609.344"), "mi"));
  add("mil mils", length(dec("0.0000254"), "mil"));
  add("hand hands", length(dec("0.1016"), "hand"));
  add("rod rods", length(dec("5.0292"), "rod"));
  add("chain chains", length(dec("20.1168"), "chain"));
  add("furlong furlongs", length(dec("201.168"), "furlong"));
  add("league leagues", length(dec("4828.032"), "league"));
  add("pt point points", length(ratio("0.0254", "72"), "pt"));
  add("ha hectare hectares", unit({ length: 2 }, dec("10000"), "ha"));
  add("are ares", unit({ length: 2 }, dec("100"), "are"));
  add("acre acres", unit({ length: 2 }, dec("4046.8564224"), "ac"));
  add("sqm", unit({ length: 2 }, d.one, "m²"));
  add("cbm", unit({ length: 3 }, d.one, "m³"));
  add("l liter liters litre litres", unit({ length: 3 }, dec("0.001"), "L"));
  add("ml milliliter milliliters millilitre millilitres", unit({ length: 3 }, dec("0.000001"), "ml"));
  add("gal gallon gallons", unit({ length: 3 }, dec("0.003785411784"), "gal"));
  add("qt quart quarts", unit({ length: 3 }, dec("0.000946352946"), "qt"));
  add("pint pints", unit({ length: 3 }, dec("0.000473176473"), "pint"));
  add("cup cups", unit({ length: 3 }, dec("0.0002365882365"), "cup"));
  add("tbsp tablespoon tablespoons", unit({ length: 3 }, dec("0.00001478676478125"), "tbsp"));
  add("tsp teaspoon teaspoons", unit({ length: 3 }, dec("0.00000492892159375"), "tsp"));
  add("mg milligram milligrams", mass(dec("0.000001"), "mg"));
  add("g gram grams", mass(dec("0.001"), "g"));
  add("kg kilogram kilograms kilo kilos", mass(d.one, "kg"));
  add("t tonne tonnes", mass(dec("1000"), "t"));
  add("lb lbs pound pounds", mass(dec("0.45359237"), "lb"));
  add("oz ounce ounces", mass(dec("0.028349523125"), "oz"));
  add("st stone stones", mass(dec("6.35029318"), "st"));
  add("ct carat carats", mass(dec("0.0002"), "ct"));
  add("centner centners", mass(dec("100"), "centner"));
  add("s sec secs second seconds", time("1", "second", "seconds"));
  add("min mins minute minutes", time("60", "minute", "minutes"));
  add("h hr hrs hour hours", time("3600", "hour", "hours"));
  add("day days", time("86400", "day", "days"));
  add("wk week weeks", time("604800", "week", "weeks"));
  add("month months", time((Number(yearSeconds) / 12).toString(), "month", "months"));
  add("yr yrs year years", time(yearSeconds, "year", "years"));
  add("rad radian radians", unit({ angle: 1 }, d.one, "rad"));
  add("° deg degree degrees", unit({ angle: 1 }, ratio("3.14159265358979323846264338327950288", "180"), "°"));
  add("bit bits", unit({ data: 1 }, d.one, "b"));
  add("byte bytes", unit({ data: 1 }, dec("8"), "B"));
  add("kelvin", unit({ temperature: 1 }, d.one, "K", undefined, d.zero));
  add("°c ºc degc celsius", celsius);
  add("°f ºf degf fahrenheit", fahrenheit);
  add("kph", unit({ length: 1, time: -1 }, ratio("1000", "3600"), "km/h"));
  add("mph", unit({ length: 1, time: -1 }, ratio("1609.344", "3600"), "mph"));
  add("knot knots kn", unit({ length: 1, time: -1 }, ratio("1852", "3600"), "kn"));
  return table;
})();

/** Symbols whose case carries meaning, such as K for kelvin, C and F as Soulver's unit reference lists them, and b and B for bits and bytes. */
const exactly: Readonly<Record<string, Unit>> = (() => {
  const table: Record<string, Unit> = { K: unit({ temperature: 1 }, d.one, "K", undefined, d.zero), C: celsius, F: fahrenheit };
  const prefixes: readonly (readonly [string, Decimal])[] = [
    ["k", dec("1e3")],
    ["K", dec("1e3")],
    ["M", dec("1e6")],
    ["G", dec("1e9")],
    ["T", dec("1e12")],
    ["P", dec("1e15")],
    ["Ki", dec("1024")],
    ["Mi", dec("1048576")],
    ["Gi", dec("1073741824")],
    ["Ti", dec("1099511627776")],
  ];
  for (const [prefix, size] of prefixes) {
    table[`${prefix}B`] = unit({ data: 1 }, d.mul(size, dec("8")), `${prefix}B`);
    table[`${prefix}b`] = unit({ data: 1 }, size, `${prefix}b`);
  }
  table["B"] = unit({ data: 1 }, dec("8"), "B");
  table["b"] = unit({ data: 1 }, d.one, "b");
  for (const [name, bytes] of [["kilobyte", "1e3"], ["megabyte", "1e6"], ["gigabyte", "1e9"], ["terabyte", "1e12"], ["kibibyte", "1024"], ["mebibyte", "1048576"], ["gibibyte", "1073741824"]] as const) {
    const made = unit({ data: 1 }, d.mul(dec(bytes), dec("8")), `${name[0]?.toUpperCase() ?? ""}${name.includes("bi") ? "i" : ""}B`);
    table[name] = made;
    table[`${name}s`] = made;
  }
  return table;
})();

/** The unit a word names, sized for the note's CSS, or undefined when it names none. */
/**
 * Units the definitions note and the note define, by name and plural, which win over Margin's own.
 * Each change makes a new map, so a sheet can keep the one before each line and start again there.
 */
let custom: ReadonlyMap<string, Unit> = new Map();

export function clearCustomUnits(): void {
  custom = new Map();
}

export const customUnits = (): ReadonlyMap<string, Unit> => custom;

export function useCustomUnits(units: ReadonlyMap<string, Unit>): void {
  custom = units;
}

/** The English plural Soulver reads for a custom unit, as watermelons, boxes and berries. */
function pluralOf(name: string): string {
  if (/[^aeiou]y$/.test(name)) return `${name.slice(0, -1)}ies`;
  if (/(?:s|x|z|ch|sh)$/.test(name)) return `${name}es`;
  return `${name}s`;
}

/** `1 watermelon = 20 lb` is 20 lb in base units, and `operation = new unit` one of a kind of its own. */
export function addCustomUnit(name: string, base: { readonly dims: Dims; readonly factor: Decimal }): void {
  const made = unit(base.dims, base.factor, name, pluralOf(name));
  custom = new Map(custom).set(name, made).set(pluralOf(name), made);
}

export function unitNamed(raw: string, css: Css): Unit | undefined {
  const mine = custom.get(raw.toLowerCase());
  if (mine) return mine;
  const exact = exactly[raw];
  if (exact) return exact;
  const lower = raw.toLowerCase();
  if (lower === "px" || lower === "pixel" || lower === "pixels") return length(d.div(dec("0.0254"), css.ppi) ?? d.zero, "px");
  if (lower === "em") return length(d.mul(css.emPx, d.div(dec("0.0254"), css.ppi) ?? d.zero), "em");
  return named[lower];
}

/** A length raised to a power, for `sq`, `square`, `cu` and `cubic`. */
export function powerOf(base: Unit, power: 2 | 3): Unit | undefined {
  if (base.dims.length !== 1 || Object.keys(base.dims).length !== 1) return undefined;
  const factor = power === 2 ? d.mul(base.factor, base.factor) : d.mul(d.mul(base.factor, base.factor), base.factor);
  return unit({ length: power }, factor, `${base.label}${power === 2 ? "²" : "³"}`);
}

export function sameDims(a: Dims, b: Dims): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as Dim[]);
  return [...keys].every((key) => (a[key] ?? 0) === (b[key] ?? 0));
}

/** a × b, or a ÷ b with `sign` −1, as one unit. Two of one label make a square, as m × m is m². */
export function productOf(a: Unit, b: Unit, sign: 1 | -1): Unit {
  const dims: Partial<Record<Dim, number>> = { ...a.dims };
  for (const [key, power] of Object.entries(b.dims) as [Dim, number][]) {
    const next = (dims[key] ?? 0) + sign * power;
    if (next === 0) delete dims[key];
    else dims[key] = next;
  }
  const factor = sign === 1 ? d.mul(a.factor, b.factor) : (d.div(a.factor, b.factor) ?? d.zero);
  if (sign === 1) return unit(dims, factor, a.label === b.label ? `${a.label}²` : `${a.label}·${b.label}`);
  return { dims, factor, label: `${a.label}/${b.label}`, ...(a.plural === undefined ? {} : { plural: `${a.plural}/${b.label}` }), over: { top: a, bottom: b } };
}

/** One per `b`, as /week in 30/week. */
export function perOf(b: Unit): Unit {
  const dims: Partial<Record<Dim, number>> = {};
  for (const [key, power] of Object.entries(b.dims) as [Dim, number][]) dims[key] = -power;
  return { dims, factor: d.div(d.one, b.factor) ?? d.zero, label: `/${b.label}`, over: { bottom: b } };
}

/** Minutes per `length`, for a pace such as 05:00/km. */
export function paceOf(length: Unit): Unit {
  return { dims: { time: 1, length: -1 }, factor: d.div(dec("60"), length.factor) ?? d.zero, label: `/${length.label}`, pace: true };
}

export const isDimensionless = (dims: Dims): boolean => Object.keys(dims).length === 0;
