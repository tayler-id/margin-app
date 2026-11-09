// The arithmetic the evaluator runs on. A kit is a set of functions over an opaque number, so the
// same parser runs on Margin's own BigInt decimal and on decimal.js.

export type Rounding = "half-up" | "down" | "up" | "floor" | "ceil" | "half-even";

export interface Kit<T> {
  readonly name: string;
  parse(text: string): T;
  fromInt(value: bigint): T;
  /** For results of sqrt, logarithms and trigonometry, which run in float64 as Soulver's do. */
  fromNumber(value: number): T;
  toNumber(value: T): number;
  add(a: T, b: T): T;
  sub(a: T, b: T): T;
  mul(a: T, b: T): T;
  /** Null when `b` is zero. */
  div(a: T, b: T): T | null;
  neg(a: T): T;
  cmp(a: T, b: T): number;
  isInteger(value: T): boolean;
  /** Rounds to `places` decimal places, which may be negative to round to tens or hundreds. */
  round(value: T, places: number, mode: Rounding): T;
  /** Plain decimal text with no exponent and no trailing zeros. */
  text(value: T): string;
  toBigInt(value: T): bigint;
}

/** m / 10^s, with s at least 0 and no trailing zeros in m once s is above 0. */
export interface BigDec {
  readonly m: bigint;
  readonly s: number;
}

const ten = (n: number) => 10n ** BigInt(n);
const divisionDigits = 40;

function normal(m: bigint, s: number): BigDec {
  while (s > 0 && m % 10n === 0n) {
    m /= 10n;
    s -= 1;
  }
  return { m, s };
}

function align(a: BigDec, b: BigDec): [bigint, bigint, number] {
  const s = Math.max(a.s, b.s);
  return [a.m * ten(s - a.s), b.m * ten(s - b.s), s];
}

function divRound(n: bigint, d: bigint, mode: Rounding): bigint {
  const negative = n < 0n !== d < 0n;
  const an = n < 0n ? -n : n;
  const ad = d < 0n ? -d : d;
  let q = an / ad;
  const r = an % ad;
  if (r !== 0n) {
    const twice = r * 2n;
    const up =
      mode === "up" ||
      (mode === "half-up" && twice >= ad) ||
      (mode === "half-even" && (twice > ad || (twice === ad && q % 2n === 1n))) ||
      (mode === "floor" && negative) ||
      (mode === "ceil" && !negative);
    if (up) q += 1n;
  }
  return negative ? -q : q;
}

export const bigDec: Kit<BigDec> = {
  name: "BigInt decimal",
  parse(text) {
    const match = /^(-?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(text);
    if (!match) throw new Error(`not a decimal: ${text}`);
    const fraction = match[3] ?? "";
    let m = BigInt(`${match[1]}${match[2] || "0"}${fraction}`);
    let s = fraction.length;
    const exponent = Number(match[4] ?? 0);
    if (exponent > 0) {
      const shift = Math.min(exponent, s);
      s -= shift;
      m *= ten(exponent - shift);
    } else s -= exponent;
    return normal(m, s);
  },
  fromInt: (value) => ({ m: value, s: 0 }),
  fromNumber(value) {
    if (!Number.isFinite(value)) throw new Error("not finite");
    return bigDec.parse(value.toPrecision(15).replace(/\.?0+(e|$)/, "$1"));
  },
  toNumber: (value) => Number(bigDec.text(value)),
  add(a, b) {
    const [x, y, s] = align(a, b);
    return normal(x + y, s);
  },
  sub(a, b) {
    const [x, y, s] = align(a, b);
    return normal(x - y, s);
  },
  mul: (a, b) => normal(a.m * b.m, a.s + b.s),
  div(a, b) {
    if (b.m === 0n) return null;
    // a.m/10^a.s ÷ b.m/10^b.s, carried to divisionDigits places past the point.
    const n = a.m * ten(divisionDigits + b.s);
    return normal(divRound(n, b.m * ten(a.s), "half-even"), divisionDigits);
  },
  neg: (a) => ({ m: -a.m, s: a.s }),
  cmp(a, b) {
    const [x, y] = align(a, b);
    return x < y ? -1 : x > y ? 1 : 0;
  },
  isInteger: (value) => value.s === 0,
  round(value, places, mode) {
    if (value.s <= places) return value;
    const drop = value.s - places;
    const q = divRound(value.m, ten(drop), mode);
    return places >= 0 ? normal(q, places) : { m: q * ten(-places), s: 0 };
  },
  text(value) {
    const negative = value.m < 0n;
    const digits = (negative ? -value.m : value.m).toString().padStart(value.s + 1, "0");
    const whole = digits.slice(0, digits.length - value.s);
    const fraction = digits.slice(digits.length - value.s);
    return `${negative ? "-" : ""}${whole}${fraction === "" ? "" : `.${fraction}`}`;
  },
  toBigInt: (value) => divRound(value.m, ten(value.s), "down"),
};
