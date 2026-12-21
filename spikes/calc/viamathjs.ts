// mathjs's own parser and BigNumber arithmetic behind a regex rewrite of Soulver's phrases. The
// rewrite carries what the answer should look like, money, percent or a radix, which mathjs has no
// type for. Its result goes through the same formatter as the hand-written evaluator.
import type { Shown, Unit, Value } from "./evaluate.ts";
import { shapeOf } from "./line.ts";
import { bigDec, type BigDec } from "./num.ts";

interface Look {
  pct?: boolean;
  money?: boolean;
  notation?: boolean;
  radix?: 2 | 8 | 16;
  places?: number;
  unitName?: string;
  per?: string;
  strip?: boolean;
}

const words = new Set([
  "plus", "minus", "times", "multiplied", "divided", "by", "to", "the", "power", "of", "remainder", "half", "square", "cube", "root", "base",
  "larger", "greater", "smaller", "lesser", "and", "midpoint", "between", "gcd", "lcm", "permutation", "permutations", "combination",
  "combinations", "clamp", "from", "is", "as", "what", "if", "on", "off", "in", "a", "percent", "number", "decimal", "dec", "rounded", "down",
  "up", "nearest", "dp", "digits", "hex", "binary", "octal", "mod", "pi", "e", "million", "thousand", "billion", "hundred", "ten", "per",
  "sqrt", "cbrt", "int", "bin", "round", "ceil", "floor", "abs", "log", "ln", "km", "m", "cm", "mm", "meter", "meters", "inch", "px", "hours",
  "hour", "minutes", "minute", "seconds", "second", "s", "day", "days", "week", "weeks", "year", "years",
]);

export function mathjsEvaluator(mathjs: unknown) {
  const library = mathjs as { create(all: unknown, config: object): MathJs; all: unknown };
  const math = library.create(library.all, { number: "BigNumber", precision: 40 });
  math.createUnit("px", { definition: math.evaluate("1/96 inch") });
  math.createUnit("year", { definition: "365.2425 day", aliases: ["years"] }, { override: true });

  function rewrite(text: string, pctVars: Set<string>, moneyVars: Set<string>, look: Look): string {
    let s = ` ${text} `
      .replace(/(?<![A-Za-z])\([^()]*[A-Za-z]{2,}[^()]*\)/g, " ")
      .replace(/×/g, "*").replace(/÷/g, "/").replace(/[−–]/g, "-").replace(/π/g, "pi")
      .replace(/0[xbo][0-9a-f_]+/gi, (literal) => literal.replaceAll("_", "")).replace(/(\d)_(?=\d)/g, "$1");
    while (/(\d),(\d{3})(?!\d)/.test(s)) s = s.replace(/(\d),(\d{3})(?!\d)/, "$1$2");
    if (/\$/.test(s) || [...moneyVars].some((name) => s.includes(name))) look.money = true;
    s = s.replace(/\$(\d[\d.]*)(bn|[kKmMbB])?(?![A-Za-z])/g, (_all, digits: string, scale?: string) => {
      if (scale === undefined) return digits;
      look.notation = true;
      return `(${digits}*1e${{ k: 3, K: 3, m: 6, M: 6, b: 9, B: 9, bn: 9 }[scale]})`;
    });
    s = s.replace(/(\d[\d.]*)(k|M|G)(?![A-Za-z])/g, (_all, digits: string, scale: string) => `(${digits}*1e${{ k: 3, M: 6, G: 9 }[scale]})`);
    s = s.replace(/(\d[\d.]*) (million|thousand|billion)\b/g, (_all, digits: string, scale: string) => `(${digits}*1e${{ thousand: 3, million: 6, billion: 9 }[scale]})`);
    // Words mathjs would read as unknown symbols are prose.
    s = s.replace(/\b[A-Za-z][A-Za-z0-9]*\b/g, (word) => (words.has(word.toLowerCase()) || /^0[xbo]/i.test(word) || pctVars.has(word) || /^v_/.test(word) ? word : " "));
    s = s.replace(/\s+/g, " ").trim();

    const pct = (expr: string) => {
      look.pct = true;
      return expr;
    };
    const p = (x: string) => `(${x.replace(/%/g, "/100")})`;
    // A proportion answers in the unit of the amount that stands beside the unknown.
    const inUnitOf = (amount: string, expr: string) => {
      const unit = /[a-z]+$/i.exec(amount)?.[0];
      if (unit === undefined) return expr;
      look.unitName = unit;
      return `(${expr}) to ${unit}`;
    };
    const sentences: [RegExp, (...m: string[]) => string][] = [
      [/^(.+) is to (.+) as (.+) is to what$/, (a, b, c) => inUnitOf(c, `${p(c)} * ${p(b)} / ${p(a)}`)],
      [/^(.+) is to (.+) as what is to (.+)$/, (a, b, d) => inUnitOf(d, `${p(d)} * ${p(a)} / ${p(b)}`)],
      [/^(.+) is (.+) to (?:the )?what power$/, (a, b) => `log(${a}, ${b})`],
      [/^(.+) is (.+)% of what$/, (a, x) => `${p(a)} / (${x}/100)`],
      [/^(.+) is (.+)% off what$/, (a, x) => `${p(a)} / (1 - ${x}/100)`],
      [/^(.+) is (.+)% on what$/, (a, x) => `${p(a)} / (1 + ${x}/100)`],
      [/^(.+)% is (.+), what is (.+)$/, (x, a, b) => pct(`(${x}/100) * ${p(b)} / ${p(a)}`)],
      [/^if (.+) is (.+)%, what is (.+)%$/, (a, x, y) => `${p(a)} * (${y}) / (${x})`],
      [/^(.+) to (.+) (?:is what %|as %)$/, (a, b) => pct(`(${p(b)} - ${p(a)}) / ${p(a)}`)],
      [/^(.+) is what % off (.+)$/, (a, b) => pct(`(${p(b)} - ${p(a)}) / ${p(b)}`)],
      [/^(.+) is what % on (.+)$/, (a, b) => pct(`(${p(a)} - ${p(b)}) / ${p(b)}`)],
      [/^(.+) (?:is what % of|as a % of) (.+)$/, (a, b) => pct(`${p(a)} / ${p(b)}`)],
      [/^(.+) in (.+) is what %$/, (a, b) => pct(`${p(a)} / ${p(b)}`)],
      [/^(.+) is what %$/, (a) => pct(p(a))],
      [/^(.+)\/(\w+) is what per (\w+)$/, (a, from, to) => {
        look.per = to;
        return `(${a}) / (1 ${from}) * (1 ${to})`;
      }],
    ];
    for (const [pattern, make] of sentences) {
      const m = pattern.exec(s);
      if (m) return make(...m.slice(1));
    }

    // Conversions and rounding at the end of the line.
    let tail = (x: string) => x;
    const ends: [RegExp, (m: RegExpExecArray) => void][] = [
      [/ (?:as|in|to) (hex|binary|octal)$/, (m) => void (look.radix = ({ hex: 16, binary: 2, octal: 8 } as const)[m[1] as "hex"])],
      [/ as base (2|8|16)$/, (m) => void (look.radix = Number(m[1]) as 2 | 8 | 16)],
      [/ (?:to decimal|as dec|as number)$/, () => {
        look.money = false;
        look.strip = true;
      }],
      [/(?: as %| as percent| %)$/, () => void (look.pct = true)],
      [/ to (\d+) (?:dp|digits)$/, (m) => {
        look.places = Number(m[1]);
        tail = (x) => `round(${x}, ${m[1]})`;
      }],
      [/ (?:rounded )?(up |down )?to nearest (\S+)$/, (m) => {
        const step = ({ ten: "10", hundred: "100", thousand: "1000" } as Record<string, string>)[m[2] as string] ?? (m[2] as string);
        const fn = m[1] === "up " ? "ceil" : m[1] === "down " ? "floor" : "round";
        look.places = 0;
        tail = (x) => `${fn}((${x}) / ${step}) * ${step}`;
      }],
      [/ rounded (down|up)$/, (m) => void (tail = (x) => `${m[1] === "down" ? "floor" : "ceil"}(${x})`)],
      [/ rounded$/, () => void (tail = (x) => `round(${x})`)],
    ];
    for (const [pattern, apply] of ends) {
      const m = pattern.exec(s);
      if (m) {
        apply(m);
        s = s.slice(0, m.index);
        break;
      }
    }
    if (/^\S+ (?:to|in) (\w+)$/.test(s) === false && /^(.+) (?:to|in) (\w+)$/.test(s)) look.unitName = /(?:to|in) (\w+)$/.exec(s)?.[1];

    const phrases: [RegExp, string | ((...m: string[]) => string)][] = [
      [/remainder of (.+?) divided by (.+)/, "mod($1, $2)"],
      [/half of (.+)/, "0.5 * ($1)"],
      [/square root of (.+)/, "sqrt($1)"],
      [/cube root of (.+)/, "cbrt($1)"],
      [/\broot (\S+) of (.+)/, "nthRoot($2, $1)"],
      [/\blog (\S+) base (\S+)/, "log($1, $2)"],
      [/(?:larger|greater) of (.+) and (.+)/, "max($1, $2)"],
      [/(?:smaller|lesser) of (.+) and (.+)/, "min($1, $2)"],
      [/midpoint between (.+) and (.+)/, "(($1) + ($2)) / 2"],
      [/gcd of (.+) and (.+)/, "gcd($1, $2)"],
      [/lcm of (.+) and (.+)/, "lcm($1, $2)"],
      [/clamp (.+) between (.+) and (.+)/, "min(max($1, $2), $3)"],
      [/clamp (.+) from (.+) to (.+)/, "min(max($1, $2), $3)"],
      [/(\S+) permutations of (\S+)/, "permutations($2, $1)"],
      [/(\S+) combinations of (\S+)/, "combinations($2, $1)"],
      [/(\S+) permutation (\S+)/, "permutations($1, $2)"],
      [/(\S+) combination (\S+)/, "combinations($1, $2)"],
      [/\bto the power of\b/g, "^"],
      [/\bmultiplied by\b/g, "*"],
      [/\bdivided by\b/g, "/"],
      [/\bplus\b/g, "+"],
      [/\bminus\b/g, "-"],
      [/\btimes\b/g, "*"],
      [/\bint\(/g, "fix("],
      [/(\S+)% of (.+)/, "($1 / 100) * ($2)"],
      [/(\S+)% on (.+)/, "(1 + $1 / 100) * ($2)"],
      [/(\S+)% off (.+)/, "(1 - $1 / 100) * ($2)"],
      [/(\d[\d.]*) (meter|hours) (\d[\d.]*) (cm|minutes)(?! to| in)/, "$1 $2 + $3 $4 to $4"],
      [/(\d[\d.]*) (meter|hours) (\d[\d.]*) (cm|minutes)/, "($1 $2 + $3 $4)"],
    ];
    for (const [pattern, out] of phrases) s = s.replace(pattern, out as string);

    // Percent arithmetic: a line that starts by adding to a percent stays a percent, and x ± p% scales x.
    if (!look.strip && /^\d[\d.]*%$/.test(s)) look.pct = true;
    if (/^\S+% [+-] /.test(s)) {
      look.pct = true;
      s = s.replace(/(\d[\d.]*)%/g, "($1 / 100)");
    }
    s = s.replace(/^(.+?) ([+-]) (\d[\d.]*)%$/, (_all, a: string, sign: string, x: string) => `(${a}) * (1 ${sign} ${x} / 100)`);
    for (const name of pctVars) s = s.replace(new RegExp(`^(.+?) ([+-]) ${name}$`), (_all, a: string, sign: string) => `(${a}) * (1 ${sign} ${name})`);
    s = s.replace(/(\d[\d.]*)%/g, "($1 / 100)");
    return tail(s);
  }

  return {
    evaluate(lines: readonly string[]): Shown<BigDec>[] {
      const scope = new Map<string, unknown>();
      const pctVars = new Set<string>();
      const moneyVars = new Set<string>();
      const names: string[] = [];
      return lines.map((raw) => {
        const shape = shapeOf(raw);
        if (shape.kind === "none") return null;
        let text = shape.text;
        for (const name of names) text = text.replaceAll(name, `v_${name.replaceAll(" ", "_")}`);
        const key = (name: string) => `v_${name.replaceAll(" ", "_")}`;
        // The last valid expression: the longest run of words that evaluates, as the hand-written option reads it.
        const parts = text.trim().split(/\s+/);
        for (let length = parts.length; length > 0; length -= 1) {
          for (let start = 0; start + length <= parts.length; start += 1) {
            const look: Look = {};
            try {
              const expr = rewrite(parts.slice(start, start + length).join(" "), new Set([...pctVars].map(key)), new Set([...moneyVars].map(key)), look);
              const result = math.evaluate(expr, scope);
              const value = toValue(math, result, look);
              if (value === null) continue;
              if (shape.assign !== undefined) {
                scope.set(key(shape.assign), result);
                if (!names.includes(shape.assign)) names.push(shape.assign);
                if (look.pct) pctVars.add(shape.assign);
                if (look.money) moneyVars.add(shape.assign);
              }
              return { value, declaration: shape.assign !== undefined };
            } catch {
              // Try a shorter run.
            }
          }
        }
        return null;
      });
    },
  };
}

interface MathJs {
  evaluate(expr: string, scope?: Map<string, unknown>): unknown;
  createUnit(name: string, definition: object, options?: object): unknown;
  format(value: unknown, options?: object): string;
}

function toValue(math: MathJs, result: unknown, look: Look): Value<BigDec> | null {
  if (typeof result === "string") {
    const radix = result.startsWith("0x") ? 16 : result.startsWith("0b") ? 2 : result.startsWith("0o") ? 8 : undefined;
    if (radix === undefined) return null;
    return { kind: "num", v: bigDec.fromInt(BigInt(result)), radix };
  }
  if (result === null || typeof result !== "object") return null;
  const unitOf = result as { formatUnits?: () => string; toNumber?: (unit: string) => number };
  if (look.strip && typeof unitOf.formatUnits === "function" && typeof unitOf.toNumber === "function") {
    return { kind: "num", v: bigDec.fromNumber(unitOf.toNumber(unitOf.formatUnits())) };
  }
  const text = math.format(result, { notation: "fixed" });
  const unitMatch = /^(-?[\d.]+(?:e[+-]?\d+)?)\s*(.*)$/.exec(text);
  if (!unitMatch) return null;
  const v = bigDec.parse(unitMatch[1] as string);
  if (look.pct) return { kind: "pct", v };
  const unitText = (unitMatch[2] as string).trim();
  const unit: Unit | undefined = unitText === "" ? undefined : { name: look.unitName ?? unitText, dim: "", factor: "1" };
  const per: Unit | undefined = look.per ? { name: look.per, dim: "time", factor: "1" } : undefined;
  return {
    kind: "num",
    v: look.places !== undefined ? bigDec.round(v, look.places, "half-up") : v,
    unit: per ? undefined : unit,
    per,
    money: look.money ? "USD" : undefined,
    notation: look.notation,
    places: look.places,
    radix: look.radix,
  };
}
