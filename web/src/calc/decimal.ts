/**
 * Decimal numbers on BigInt, so 0.1 + 0.2 is 0.3. A value is m / 10^s with s at least 0 and, once s is
 * above 0, no trailing zero in m. Division carries 40 places, and the functions that need more than
 * + − × ÷ run in float64 and come back through fromNumber, as Soulver's do.
 */
export interface Decimal {
  readonly m: bigint;
  readonly s: number;
}

export type Rounding = "half-up" | "half-even" | "floor" | "ceil" | "down";

const divisionPlaces = 40;
const ten = (n: number) => 10n ** BigInt(n);

function normal(m: bigint, s: number): Decimal {
  let mantissa = m;
  let scale = s;
  while (scale > 0 && mantissa % 10n === 0n) {
    mantissa /= 10n;
    scale -= 1;
  }
  return { m: mantissa, s: scale };
}

function aligned(a: Decimal, b: Decimal): [bigint, bigint, number] {
  const s = Math.max(a.s, b.s);
  return [a.m * ten(s - a.s), b.m * ten(s - b.s), s];
}

function divided(n: bigint, d: bigint, mode: Rounding): bigint {
  const negative = n < 0n !== d < 0n;
  const top = n < 0n ? -n : n;
  const bottom = d < 0n ? -d : d;
  let q = top / bottom;
  const r = top % bottom;
  if (r !== 0n) {
    const twice = r * 2n;
    const up =
      (mode === "half-up" && twice >= bottom) ||
      (mode === "half-even" && (twice > bottom || (twice === bottom && q % 2n === 1n))) ||
      (mode === "floor" && negative) ||
      (mode === "ceil" && !negative);
    if (up) q += 1n;
  }
  return negative ? -q : q;
}

/** Decimal text such as `-12.5` or `3e6`. Null for anything else. */
export function parseDecimal(text: string): Decimal | null {
  const match = /^(-?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!match || (match[2] === "" && (match[3] ?? "") === "")) return null;
  const fraction = match[3] ?? "";
  let m = BigInt(`${match[1] ?? ""}${match[2] || "0"}${fraction}`);
  let s = fraction.length;
  const exponent = Number(match[4] ?? 0);
  if (exponent > 0) {
    const shift = Math.min(exponent, s);
    s -= shift;
    m *= ten(exponent - shift);
  } else {
    s -= exponent;
  }
  return normal(m, s);
}

export const fromInt = (value: bigint): Decimal => ({ m: value, s: 0 });
export const zero = fromInt(0n);
export const one = fromInt(1n);

/** A float64 result as a decimal of its 15 significant digits, or null when it is not a number. */
export function fromNumber(value: number): Decimal | null {
  if (!Number.isFinite(value)) return null;
  return parseDecimal(value.toPrecision(15));
}

export const add = (a: Decimal, b: Decimal): Decimal => {
  const [x, y, s] = aligned(a, b);
  return normal(x + y, s);
};
export const sub = (a: Decimal, b: Decimal): Decimal => {
  const [x, y, s] = aligned(a, b);
  return normal(x - y, s);
};
export const mul = (a: Decimal, b: Decimal): Decimal => normal(a.m * b.m, a.s + b.s);
export const neg = (a: Decimal): Decimal => ({ m: -a.m, s: a.s });

/** a ÷ b to 40 places, or null when b is zero. */
export function div(a: Decimal, b: Decimal): Decimal | null {
  if (b.m === 0n) return null;
  return normal(divided(a.m * ten(divisionPlaces + b.s), b.m * ten(a.s), "half-even"), divisionPlaces);
}

export function compare(a: Decimal, b: Decimal): number {
  const [x, y] = aligned(a, b);
  return x < y ? -1 : x > y ? 1 : 0;
}

export const isInteger = (value: Decimal): boolean => value.s === 0;

/** Rounds to `places` decimal places. A negative count rounds to tens, hundreds and so on. */
export function round(value: Decimal, places: number, mode: Rounding): Decimal {
  if (value.s <= places) return value;
  const q = divided(value.m, ten(value.s - places), mode);
  return places >= 0 ? normal(q, places) : { m: q * ten(-places), s: 0 };
}

/** Plain text with no exponent and no trailing zeros. */
export function decimalText(value: Decimal): string {
  const negative = value.m < 0n;
  const digits = (negative ? -value.m : value.m).toString().padStart(value.s + 1, "0");
  const whole = digits.slice(0, digits.length - value.s);
  const fraction = digits.slice(digits.length - value.s);
  return `${negative ? "-" : ""}${whole}${fraction === "" ? "" : `.${fraction}`}`;
}

export const toNumber = (value: Decimal): number => Number(decimalText(value));

/** The integer part, toward zero. */
export const toBigInt = (value: Decimal): bigint => divided(value.m, ten(value.s), "down");
