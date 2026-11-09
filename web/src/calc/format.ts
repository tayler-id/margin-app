import { decimalText, fromInt, isInteger, mul, round, toBigInt, toNumber, type Decimal } from "./decimal";
import type { Unit } from "./units";

const signs: Readonly<Record<string, string>> = { USD: "$", EUR: "€", GBP: "£", RUB: "₽", JPY: "¥" };
const symbols = ["", "k", "M", "G", "T"];

/** An answer shows up to 10 decimal places, as Soulver's do. */
const places = 10;

function grouped(text: string): string {
  const negative = text.startsWith("-");
  const [whole = "", fraction] = (negative ? text.slice(1) : text).split(".");
  return `${negative ? "-" : ""}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${fraction === undefined ? "" : `.${fraction}`}`;
}

function fixed(value: Decimal, count: number): string {
  const [whole = "", fraction = ""] = decimalText(round(value, count, "half-up")).split(".");
  return count > 0 ? `${whole}.${fraction.padEnd(count, "0")}` : whole;
}

/** Large-number notation with up to four significant digits, as `3.406G`. */
function notation(value: Decimal): string {
  const x = toNumber(value);
  const k = Math.min(Math.floor(Math.log10(Math.abs(x)) / 3), symbols.length - 1);
  return `${Number((x / 1000 ** k).toPrecision(4))}${symbols[k] ?? ""}`;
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
}

export function formatNumber(value: Decimal, written: boolean, shape: Shape): string {
  if (shape.notation && wantsNotation(value, written)) return notation(value);
  return grouped(decimalText(round(value, places, "half-up")));
}

/** Money rounds to two places, except where a line declares it, which Soulver shows as held. */
export function formatMoney(amount: Decimal, currency: string, written: boolean, shape: Shape, declared = false, per?: Unit): string {
  const sign = signs[currency] ?? `${currency} `;
  const rate = per === undefined ? "" : `/${per.label}`;
  if (shape.notation && written && wantsNotation(amount, true)) return `${sign}${notation(amount)}${rate}`;
  if (declared) return `${sign}${grouped(decimalText(round(amount, places, "half-up")))}${rate}`;
  return `${sign}${grouped(fixed(amount, 2))}${rate}`;
}

/** A percent to 10 places, as 71.4285714286%. */
export function formatPercent(ratio: Decimal): string {
  return `${grouped(decimalText(round(mul(ratio, fromInt(100n)), places, "half-up")))}%`;
}

/** An amount with a unit, to two places as Soulver's unit answers show, with a time unit named in full. */
export function formatQuantity(amount: Decimal, unit: Unit): string {
  if (unit.pace) {
    const seconds = Math.round(toNumber(amount) * 60);
    const two = (n: number) => String(n).padStart(2, "0");
    return `${two(Math.floor(seconds / 60))}:${two(seconds % 60)}${unit.label}`;
  }
  const rounded = decimalText(round(amount, 2, "half-up"));
  if (unit.label.startsWith("/")) return `${grouped(rounded)}${unit.label}`;
  const label = unit.plural !== undefined && rounded !== "1" ? unit.plural : unit.label;
  return label === "°" ? `${grouped(rounded)}°` : `${grouped(rounded)} ${label}`;
}
