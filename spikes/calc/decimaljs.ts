// A kit over decimal.js. compare.ts loads the library from a folder outside the repository, as
// M20.1 loaded its comparison parser. 40 significant digits, as the BigInt kit divides to 40 places.
import type { Kit, Rounding } from "./num.ts";

interface Dec {
  plus(b: Dec): Dec;
  minus(b: Dec): Dec;
  times(b: Dec): Dec;
  div(b: Dec): Dec;
  neg(): Dec;
  cmp(b: Dec): number;
  isInteger(): boolean;
  isZero(): boolean;
  toDecimalPlaces(places: number, mode: number): Dec;
  toFixed(): string;
  toNumber(): number;
}
type DecimalClass = (new (value: string | number) => Dec) & { clone(config: object): DecimalClass } & Record<string, number>;

export function decimalJsKit(base: unknown): Kit<Dec> {
  const Decimal = (base as DecimalClass).clone({ precision: 40 });
  const modes: Record<Rounding, number> = { "half-up": 4, down: 1, up: 0, floor: 3, ceil: 2, "half-even": 6 };
  const kit: Kit<Dec> = {
    name: "decimal.js",
    parse: (text) => new Decimal(text),
    fromInt: (value) => new Decimal(value.toString()),
    fromNumber: (value) => new Decimal(value.toPrecision(15)),
    toNumber: (value) => value.toNumber(),
    add: (a, b) => a.plus(b),
    sub: (a, b) => a.minus(b),
    mul: (a, b) => a.times(b),
    div: (a, b) => (b.isZero() ? null : a.div(b)),
    neg: (a) => a.neg(),
    cmp: (a, b) => a.cmp(b),
    isInteger: (value) => value.isInteger(),
    round(value, places, mode) {
      if (places >= 0) return value.toDecimalPlaces(places, modes[mode]);
      const step = new Decimal(`1e${-places}`);
      return value.div(step).toDecimalPlaces(0, modes[mode]).times(step);
    },
    text: (value) => value.toFixed(),
    toBigInt: (value) => BigInt(value.toDecimalPlaces(0, 1).toFixed()),
  };
  return kit;
}
