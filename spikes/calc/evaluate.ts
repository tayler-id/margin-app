// A hand-written evaluator: line passes, sentence patterns, then a Pratt parser that works out a
// value as it reads. Generic over the number kit, so the same rules run on any decimal.
import { lex, type Token } from "./lexer.ts";
import { shapeOf } from "./line.ts";
import type { Kit, Rounding } from "./num.ts";

export interface Unit {
  readonly name: string;
  readonly dim: string;
  /** Size in the dimension's base unit, as decimal text. */
  readonly factor: string;
}

export type Value<T> =
  | { readonly kind: "num"; readonly v: T; readonly unit?: Unit; readonly per?: Unit; readonly money?: string; readonly notation?: boolean; readonly places?: number; readonly radix?: 2 | 8 | 16 }
  | { readonly kind: "pct"; readonly v: T };

export type Shown<T> = { readonly value: Value<T>; readonly declaration: boolean } | null;

const year = "31556952"; // 365.2425 days, as Soulver's rate answers count it
const units: Record<string, Unit> = {};
function unit(names: string[], dim: string, factor: string) {
  for (const name of names) units[name] = { name: names[0] as string, dim, factor };
}
unit(["mm", "millimeter", "millimeters", "millimetre", "millimetres"], "length", "0.001");
unit(["cm", "centimeter", "centimeters", "centimetre", "centimetres"], "length", "0.01");
unit(["m", "meter", "meters", "metre", "metres"], "length", "1");
unit(["km", "kilometer", "kilometers", "kilometre", "kilometres"], "length", "1000");
unit(["inch", "inches"], "length", "0.0254");
unit(["px", "pixel", "pixels"], "length", String(0.0254 / 96));
unit(["pt", "point", "points"], "length", String(0.0254 / 72));
unit(["seconds", "second", "s", "sec", "secs"], "time", "1");
unit(["minutes", "minute", "min", "mins"], "time", "60");
unit(["hours", "hour", "h", "hr", "hrs"], "time", "3600");
unit(["days", "day"], "time", "86400");
unit(["weeks", "week"], "time", "604800");
unit(["months", "month"], "time", String(Number(year) / 12));
unit(["years", "year"], "time", year);

const codes = new Set(["usd", "eur", "gbp", "rub", "jpy", "aud", "cad", "dkk"]);
const functions = new Set(["sqrt", "cbrt", "int", "hex", "bin", "round", "ceil", "floor", "abs", "fact", "ln", "log", "log2", "log10", "exp", "sin", "cos", "tan"]);
const keywords = new Set([
  "plus", "minus", "times", "multiplied", "divided", "by", "to", "the", "power", "of", "remainder", "half", "square", "cube", "root", "base",
  "larger", "greater", "smaller", "lesser", "and", "midpoint", "between", "gcd", "lcm", "permutation", "permutations", "combination", "combinations",
  "clamp", "from", "is", "as", "what", "if", "on", "off", "in", "a", "percent", "number", "decimal", "dec", "rounded", "down", "up", "nearest",
  "dp", "digits", "hex", "binary", "octal", "mod", "pi", "e", "million", "thousand", "billion", "hundred", "ten", "per", "x",
]);

class Fail extends Error {}

export function makeEvaluator<T>(kit: Kit<T>) {
  let VARS = new Map<string, Value<T>>();
  const n = (text: string) => kit.parse(text);
  const zero = kit.fromInt(0n);
  const one = kit.fromInt(1n);
  const hundred = kit.fromInt(100n);
  const num = (v: T, more: Partial<Extract<Value<T>, { kind: "num" }>> = {}): Value<T> => ({ kind: "num", v, ...more });
  const div = (a: T, b: T) => {
    const q = kit.div(a, b);
    if (q === null) throw new Fail("division by zero");
    return q;
  };
  const float = (f: (x: number) => number) => (v: T) => kit.fromNumber(f(kit.toNumber(v)));

  function toBase(value: Extract<Value<T>, { kind: "num" }>): T {
    return value.unit ? kit.mul(value.v, n(value.unit.factor)) : value.v;
  }
  function inUnit(base: T, target: Unit): T {
    return div(base, n(target.factor));
  }
  function ratio(value: Value<T>): T {
    return value.kind === "pct" ? value.v : value.v;
  }
  function plain(value: Value<T>): T {
    if (value.kind === "pct") return value.v;
    return value.v;
  }
  function factorial(v: T): T {
    let out = 1n;
    for (let i = 2n; i <= kit.toBigInt(v); i += 1n) out *= i;
    return kit.fromInt(out);
  }
  function gcd(a: bigint, b: bigint): bigint {
    return b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b);
  }

  /** Adds or subtracts, with Soulver's percentage and unit rules. */
  function addLike(a: Value<T>, b: Value<T>, sign: 1 | -1): Value<T> {
    const op = (x: T, y: T) => (sign === 1 ? kit.add(x, y) : kit.sub(x, y));
    if (a.kind === "num" && b.kind === "pct") return { ...a, v: kit.mul(a.v, op(one, b.v)), notation: a.notation };
    if (a.kind === "pct") return { kind: "pct", v: op(a.v, ratio(b)) };
    if (b.kind === "num" && a.unit && b.unit && a.unit.dim === b.unit.dim) {
      const bigger = kit.cmp(n(a.unit.factor), n(b.unit.factor)) >= 0 ? a.unit : b.unit;
      return num(inUnit(op(toBase(a), toBase(b)), bigger), { unit: bigger });
    }
    if (b.kind === "num") return { ...a, v: op(a.v, b.v), unit: a.unit ?? b.unit, money: a.money ?? b.money, per: a.per ?? b.per, notation: a.notation || b.notation, places: undefined };
    throw new Fail("cannot add");
  }
  function mulLike(a: Value<T>, b: Value<T>): Value<T> {
    if (a.kind === "pct" && b.kind === "pct") return { kind: "pct", v: kit.mul(a.v, b.v) };
    if (a.kind === "pct" && b.kind === "num") return { ...b, v: kit.mul(a.v, b.v), places: undefined };
    if (b.kind === "pct" && a.kind === "num") return { ...a, v: kit.mul(a.v, b.v), places: undefined };
    if (a.kind === "num" && b.kind === "num") {
      if (a.per && b.unit && a.per.dim === b.unit.dim) return num(kit.mul(a.v, div(toBase(b), n(a.per.factor))), { money: a.money, unit: a.unit });
      return num(kit.mul(a.v, b.v), { unit: a.unit ?? b.unit, money: a.money ?? b.money, notation: a.notation || b.notation });
    }
    throw new Fail("cannot multiply");
  }
  function divLike(a: Value<T>, b: Value<T>): Value<T> {
    if (a.kind === "num" && b.kind === "num") {
      if (a.unit && b.unit && a.unit.dim === b.unit.dim) return num(div(toBase(a), toBase(b)));
      return num(div(a.v, b.v), { unit: b.unit ? undefined : a.unit, money: a.money, notation: a.notation });
    }
    if (a.kind === "pct" && b.kind === "pct") return num(div(a.v, b.v));
    return num(div(plain(a), plain(b)));
  }
  function powLike(a: Value<T>, b: Value<T>): Value<T> {
    const exponent = plain(b);
    if (kit.isInteger(exponent) && kit.cmp(exponent, zero) >= 0) {
      let out = one;
      for (let i = 0n; i < kit.toBigInt(exponent); i += 1n) out = kit.mul(out, plain(a));
      return num(out);
    }
    return num(kit.fromNumber(kit.toNumber(plain(a)) ** kit.toNumber(exponent)));
  }

  function roundTo(value: Value<T>, places: number, mode: Rounding): Value<T> {
    if (value.kind === "pct") return { kind: "pct", v: kit.round(value.v, places + 2, mode) };
    return { ...value, v: kit.round(value.v, places, mode), places: Math.max(places, 0) };
  }
  function nearest(value: Value<T>, step: T, mode: Rounding): Value<T> {
    if (value.kind === "pct") throw new Fail("nearest percent");
    const q = kit.round(div(value.v, step), 0, mode);
    return { ...value, v: kit.mul(q, step), places: 0 };
  }

  /** The value of one line, given the variables declared above it. */
  function evaluateLine(raw: string): Shown<T> {
    const vars = VARS;
    const shape = shapeOf(raw);
    if (shape.kind === "none") return null;
    let tokens = lex(shape.text);
    tokens = dropWordyParens(tokens);
    tokens = withVariables(tokens, vars);
    tokens = tokens.filter((token) => token.t !== "word" || keywords.has(token.w) || token.w in units || codes.has(token.w) || functions.has(token.w));
    if (tokens.length === 0) return null;
    // SoulverCore reads the last valid expression on a line, so leading words that start none drop away.
    let value: Value<T> | null = null;
    for (let start = 0; start < tokens.length && value === null; start += 1) {
      try {
        value = sentence(tokens.slice(start)) ?? expression(tokens.slice(start));
      } catch (error) {
        if (!(error instanceof Fail)) throw error;
      }
    }
    if (value === null) return null;
    if (shape.assign !== undefined) vars.set(shape.assign, value);
    return { value, declaration: shape.assign !== undefined };
  }

  /** `(for iPhone 16)` is a comment, `6 (3)` and `sqrt(16)` are not. */
  function dropWordyParens(tokens: Token[]): Token[] {
    const out: Token[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i] as Token;
      if (token.t === "op" && token.o === "(") {
        const close = tokens.findIndex((other, j) => j > i && other.t === "op" && other.o === ")");
        const inside = close < 0 ? [] : tokens.slice(i + 1, close);
        const before = out.at(-1);
        const call = before?.t === "word" && functions.has(before.w);
        if (!call && inside.some((other) => other.t === "word" && !keywords.has(other.w) && !(other.w in units))) {
          i = close;
          continue;
        }
      }
      out.push(token);
    }
    return out;
  }

  function withVariables(tokens: Token[], vars: Map<string, Value<T>>): Token[] {
    const names = [...vars.keys()].sort((a, b) => b.split(" ").length - a.split(" ").length);
    const out: Token[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const found = names.find((name) => {
        const words = name.split(" ");
        return words.every((word, k) => {
          const token = tokens[i + k];
          return token?.t === "word" && token.w === word;
        });
      });
      if (found !== undefined) {
        out.push({ t: "var", name: found });
        i += found.split(" ").length - 1;
        continue;
      }
      out.push(tokens[i] as Token);
    }
    // A variable reads its value in place.
    return out.map((token) => token);
  }

  // Sentence patterns: literal words, `$` slots that hold expressions.
  type Pattern = readonly string[];
  const patterns: readonly [Pattern, (s: Value<T>[]) => Value<T>][] = [
    [["$", "is", "to", "$", "as", "$", "is", "to", "what"], ([a, b, c]) => proportion(c as Value<T>, b as Value<T>, a as Value<T>)],
    [["$", "is", "to", "$", "as", "what", "is", "to", "$"], ([a, b, d]) => proportion(d as Value<T>, a as Value<T>, b as Value<T>)],
    [["$", "is", "$", "to", "what", "power"], ([a, b]) => num(kit.fromNumber(Math.log(kit.toNumber(plain(a as Value<T>))) / Math.log(kit.toNumber(plain(b as Value<T>)))))],
    [["$", "is", "$", "to", "the", "what", "power"], ([a, b]) => num(kit.fromNumber(Math.log(kit.toNumber(plain(a as Value<T>))) / Math.log(kit.toNumber(plain(b as Value<T>)))))],
    [["$", "is", "$", "of", "what"], ([a, p]) => divLike(a as Value<T>, p as Value<T>)],
    [["$", "is", "$", "off", "what"], ([a, p]) => withMoney(a as Value<T>, div(plain(a as Value<T>), kit.sub(one, plain(p as Value<T>))))],
    [["$", "is", "$", "on", "what"], ([a, p]) => withMoney(a as Value<T>, div(plain(a as Value<T>), kit.add(one, plain(p as Value<T>))))],
    [["$", "is", "$", ",", "what", "is", "$"], ([p, a, b]) => ({ kind: "pct", v: div(kit.mul(plain(p as Value<T>), plain(b as Value<T>)), plain(a as Value<T>)) })],
    [["if", "$", "is", "$", ",", "what", "is", "$"], ([a, p, q]) => num(div(kit.mul(plain(a as Value<T>), plain(q as Value<T>)), plain(p as Value<T>)))],
    [["$", "to", "$", "is", "what", "%"], ([a, b]) => change(a as Value<T>, b as Value<T>)],
    [["$", "to", "$", "as", "%"], ([a, b]) => change(a as Value<T>, b as Value<T>)],
    [["$", "is", "what", "%", "off", "$"], ([a, b]) => ({ kind: "pct", v: div(kit.sub(plain(b as Value<T>), plain(a as Value<T>)), plain(b as Value<T>)) })],
    [["$", "is", "what", "%", "on", "$"], ([a, b]) => ({ kind: "pct", v: div(kit.sub(plain(a as Value<T>), plain(b as Value<T>)), plain(b as Value<T>)) })],
    [["$", "is", "what", "%", "of", "$"], ([a, b]) => ({ kind: "pct", v: div(plain(a as Value<T>), plain(b as Value<T>)) })],
    [["$", "as", "a", "%", "of", "$"], ([a, b]) => ({ kind: "pct", v: div(plain(a as Value<T>), plain(b as Value<T>)) })],
    [["$", "in", "$", "is", "what", "%"], ([a, b]) => ({ kind: "pct", v: div(plain(a as Value<T>), plain(b as Value<T>)) })],
    [["$", "is", "what", "%"], ([a]) => ({ kind: "pct", v: plain(a as Value<T>) })],
    [["$", "is", "what", "per", "$"], ([a, target]) => perUnit(a as Value<T>, target as Value<T>)],
  ];
  function withMoney(like: Value<T>, v: T): Value<T> {
    return like.kind === "num" ? { ...like, v } : num(v);
  }
  function change(a: Value<T>, b: Value<T>): Value<T> {
    return { kind: "pct", v: div(kit.sub(plain(b), plain(a)), plain(a)) };
  }
  /** x is to y as z is to what: z × y ÷ x, in z's unit, or the unit that keeps it above 1. */
  function proportion(z: Value<T>, y: Value<T>, x: Value<T>): Value<T> {
    if (z.kind !== "num" || y.kind !== "num" || x.kind !== "num") throw new Fail("proportion");
    const scale = x.unit && y.unit ? div(toBase(y), toBase(x)) : div(y.v, x.v);
    let out = num(kit.mul(z.v, scale), { unit: z.unit ?? (x.unit ? undefined : y.unit) });
    if (out.kind === "num" && out.unit?.dim === "length" && kit.cmp(out.v, one) < 0) {
      const smaller = Object.values(units).filter((u) => u.dim === "length" && ["mm", "cm", "m", "km"].includes(u.name) && kit.cmp(n(u.factor), n(out.unit?.factor ?? "1")) < 0);
      const best = smaller.sort((p, q) => kit.cmp(n(q.factor), n(p.factor))).find((u) => kit.cmp(inUnit(toBase(out as Extract<Value<T>, { kind: "num" }>), u), one) >= 0);
      if (best) out = num(inUnit(toBase(out), best), { unit: best });
    }
    return out;
  }
  function perUnit(a: Value<T>, target: Value<T>): Value<T> {
    if (a.kind !== "num" || !a.per || target.kind !== "num" || !target.unit) throw new Fail("per");
    return { ...a, v: div(kit.mul(a.v, n(target.unit.factor)), n(a.per.factor)), per: target.unit };
  }

  function sentence(tokens: Token[]): Value<T> | null {
    for (const [pattern, make] of patterns) {
      const slots = match(pattern, 0, tokens, 0);
      if (slots === null) continue;
      try {
        return make(slots.map((slot) => expression(slot)));
      } catch (error) {
        if (!(error instanceof Fail)) throw error;
      }
    }
    return null;
  }
  function literal(token: Token | undefined, word: string): boolean {
    if (token === undefined) return false;
    if (word === "%" || word === ",") return token.t === "op" && token.o === word;
    return token.t === "word" && token.w === word;
  }
  function match(pattern: Pattern, p: number, tokens: Token[], at: number): Token[][] | null {
    if (p === pattern.length) return at === tokens.length ? [] : null;
    const part = pattern[p] as string;
    if (part !== "$") return literal(tokens[at], part) ? match(pattern, p + 1, tokens, at + 1) : null;
    for (let end = at + 1; end <= tokens.length; end += 1) {
      const rest = match(pattern, p + 1, tokens, end);
      if (rest !== null) return [tokens.slice(at, end), ...rest];
    }
    return null;
  }

  // The Pratt parser.
  function expression(tokens: Token[]): Value<T> {
    let at = 0;
    const peek = (k = 0) => tokens[at + k];
    const isWord = (word: string, k = 0) => literal(peek(k), word);
    const isOp = (o: string, k = 0) => {
      const token = peek(k);
      return token?.t === "op" && token.o === o;
    };
    const want = (word: string) => {
      if (!isWord(word) && !isOp(word)) throw new Fail(`wanted ${word}`);
      at += 1;
    };

    function primary(): Value<T> {
      const token = peek();
      if (token === undefined) throw new Fail("ran out");
      if (token.t === "op" && (token.o === "-" || token.o === "+")) {
        at += 1;
        const inner = parse(30);
        return token.o === "-" ? (inner.kind === "pct" ? { kind: "pct", v: kit.neg(inner.v) } : { ...inner, v: kit.neg(inner.v) }) : inner;
      }
      if (token.t === "op" && token.o === "(") {
        at += 1;
        const inner = parse(0);
        want(")");
        return inner;
      }
      if (token.t === "var") {
        at += 1;
        return quantity(VARS.get(token.name) as Value<T>);
      }
      if (token.t === "cur") {
        at += 1;
        const amount = primary();
        if (amount.kind !== "num") throw new Fail("money");
        return { ...amount, money: token.code };
      }
      if (token.t === "num") {
        at += 1;
        const digits = token.radix === 10 ? token.digits : BigInt(`0${({ 16: "x", 8: "o", 2: "b" } as const)[token.radix]}${token.digits}`).toString();
        let v = kit.mul(n(digits), n(`1e${token.scale}`));
        if (isWord("million") || isWord("thousand") || isWord("billion")) {
          v = kit.mul(v, n({ thousand: "1e3", million: "1e6", billion: "1e9" }[(peek() as { w: "thousand" | "million" | "billion" }).w]));
          at += 1;
        }
        const percent = peek();
        if (percent?.t === "op" && percent.o === "%" && !percent.spaced) {
          at += 1;
          return { kind: "pct", v: div(v, hundred) };
        }
        return quantity(num(v, { notation: token.notation || undefined }));
      }
      if (token.t === "word") {
        const w = token.w;
        at += 1;
        if (w === "pi") return num(n("3.14159265358979323846264338327950288"));
        if (w === "e") return num(n("2.71828182845904523536028747135266250"));
        if (w === "half" && isWord("of")) {
          at += 1;
          return mulLike(num(n("0.5")), parse(25));
        }
        if ((w === "square" || w === "cube") && isWord("root") && isWord("of", 1)) {
          at += 2;
          return num((w === "square" ? float(Math.sqrt) : float(Math.cbrt))(plain(parse(25))));
        }
        if (w === "root") {
          const degree = parse(45);
          if (isWord("of")) at += 1;
          const radicand = parse(25);
          return num(kit.fromNumber(kit.toNumber(plain(radicand)) ** (1 / kit.toNumber(plain(degree)))));
        }
        if (w === "log" && !isOp("(")) {
          const x = parse(45);
          if (isWord("base")) {
            at += 1;
            const b = parse(45);
            return num(kit.fromNumber(Math.log(kit.toNumber(plain(x))) / Math.log(kit.toNumber(plain(b)))));
          }
          return num(float(Math.log10)(plain(x)));
        }
        if (["larger", "greater", "smaller", "lesser"].includes(w) && isWord("of")) {
          at += 1;
          const a = parse(15);
          want("and");
          const b = parse(15);
          const bigger = kit.cmp(plain(a), plain(b)) >= 0;
          return (w === "larger" || w === "greater") === bigger ? a : b;
        }
        if (w === "midpoint" && isWord("between")) {
          at += 1;
          const a = parse(15);
          want("and");
          const b = parse(15);
          return addLike(a, num(div(kit.sub(plain(b), plain(a)), n("2"))), 1);
        }
        if ((w === "gcd" || w === "lcm") && isWord("of")) {
          at += 1;
          const a = kit.toBigInt(plain(parse(15)));
          want("and");
          const b = kit.toBigInt(plain(parse(15)));
          const g = gcd(a, b);
          return num(kit.fromInt(w === "gcd" ? g : (a * b) / g));
        }
        if (w === "clamp") {
          const x = parse(15);
          const between = isWord("between");
          want(between ? "between" : "from");
          const lo = parse(15);
          want(between ? "and" : "to");
          const hi = parse(15);
          if (kit.cmp(plain(x), plain(lo)) < 0) return lo;
          if (kit.cmp(plain(x), plain(hi)) > 0) return hi;
          return x;
        }
        if (w === "remainder" && isWord("of")) {
          at += 1;
          const a = parse(25);
          want("divided");
          want("by");
          const b = parse(25);
          return num(kit.sub(plain(a), kit.mul(kit.round(div(plain(a), plain(b)), 0, "floor"), plain(b))));
        }
        if (functions.has(w)) {
          const arg = isOp("(") ? primary() : parse(45);
          return call(w, arg);
        }
        if (w in units) return num(one, { unit: { ...(units[w] as Unit), name: w } });
        throw new Fail(`word ${w}`);
      }
      throw new Fail("primary");
    }

    /** A number takes the unit after it, a rate after `/`, and more amounts of the same kind. */
    function quantity(value: Value<T>): Value<T> {
      if (value.kind !== "num") return value;
      let out = value;
      const next = peek();
      if (!out.unit && next?.t === "word" && next.w in units) {
        at += 1;
        out = { ...out, unit: units[next.w] };
      }
      if (isOp("/") && peek(1)?.t === "word" && (peek(1) as { w: string }).w in units && units[(peek(1) as { w: string }).w]?.dim === "time") {
        out = { ...out, per: units[(peek(1) as { w: string }).w] };
        at += 2;
      }
      while (out.unit && peek()?.t === "num" && peek(1)?.t === "word" && units[(peek(1) as { w: string }).w]?.dim === out.unit.dim) {
        const more = primary() as Extract<Value<T>, { kind: "num" }>;
        const smaller = more.unit as Unit;
        out = num(inUnit(kit.add(toBase(out), toBase(more)), smaller), { unit: smaller });
      }
      return out;
    }

    function call(name: string, arg: Value<T>): Value<T> {
      const x = plain(arg);
      switch (name) {
        case "sqrt": return num(float(Math.sqrt)(x));
        case "cbrt": return num(float(Math.cbrt)(x));
        case "int": return num(kit.round(x, 0, "down"));
        case "hex": return num(x, { radix: 16 });
        case "bin": return num(x, { radix: 2 });
        case "round": return num(kit.round(x, 0, "half-up"));
        case "ceil": return num(kit.round(x, 0, "ceil"));
        case "floor": return num(kit.round(x, 0, "floor"));
        case "abs": return num(kit.cmp(x, zero) < 0 ? kit.neg(x) : x);
        case "fact": return num(factorial(x));
        case "ln": return num(float(Math.log)(x));
        case "log": case "log10": return num(float(Math.log10)(x));
        case "log2": return num(float(Math.log2)(x));
        case "exp": return num(float(Math.exp)(x));
        case "sin": return num(float(Math.sin)(x));
        case "cos": return num(float(Math.cos)(x));
        case "tan": return num(float(Math.tan)(x));
        default: throw new Fail(name);
      }
    }

    /** The target after as, to or in. */
    function convert(value: Value<T>): Value<T> {
      const token = peek();
      if (isOp("%") || isWord("percent")) {
        at += 1;
        return { kind: "pct", v: plain(value) };
      }
      if (isWord("number") || isWord("decimal") || isWord("dec")) {
        at += 1;
        return num(plain(value), { notation: value.kind === "num" ? value.notation : undefined });
      }
      if (isWord("hex") || isWord("binary") || isWord("octal")) {
        at += 1;
        return num(plain(value), { radix: token?.t === "word" && token.w === "hex" ? 16 : token?.t === "word" && token.w === "binary" ? 2 : 8 });
      }
      if (isWord("base")) {
        at += 1;
        const radix = Number(kit.text(plain(primary())));
        if (radix !== 2 && radix !== 8 && radix !== 16 && radix !== 10) throw new Fail("radix");
        return num(plain(value), { radix: radix === 10 ? undefined : radix });
      }
      if (isWord("nearest")) {
        at += 1;
        return nearest(value, step(), "half-up");
      }
      if (peek()?.t === "num" && (isWord("dp", 1) || isWord("digits", 1))) {
        const places = Number(kit.text(plain(primary())));
        at += 1;
        return roundTo(value, places, "half-up");
      }
      if (token?.t === "word" && token.w in units && value.kind === "num") {
        at += 1;
        const target = { ...(units[token.w] as Unit), name: token.w };
        if (!value.unit || value.unit.dim !== target.dim) throw new Fail("units");
        return num(inUnit(toBase(value), target), { unit: target });
      }
      throw new Fail("convert");
    }
    function step(): T {
      const named = { ten: "10", hundred: "100", thousand: "1000", million: "1000000" } as const;
      const token = peek();
      if (token?.t === "word" && token.w in named) {
        at += 1;
        return n(named[token.w as keyof typeof named]);
      }
      return plain(primary());
    }

    function infix(left: Value<T>, minBp: number): Value<T> | null {
      const token = peek();
      if (token === undefined) return null;
      const bp = (b: number) => b > minBp;
      if (token.t === "op") {
        if ((token.o === "+" || token.o === "-") && bp(10)) {
          at += 1;
          return addLike(left, parse(10), token.o === "+" ? 1 : -1);
        }
        if (token.o === "*" && bp(20)) {
          at += 1;
          return mulLike(left, parse(20));
        }
        if (token.o === "/" && bp(20)) {
          at += 1;
          return divLike(left, parse(20));
        }
        if (token.o === "^" && bp(40)) {
          at += 1;
          return powLike(left, parse(39));
        }
        if (token.o === "(" && bp(20)) return mulLike(left, primary());
        if (token.o === "%" && token.spaced && bp(1)) {
          at += 1;
          return { kind: "pct", v: plain(left) };
        }
        return null;
      }
      if (token.t !== "word") return null;
      const w = token.w;
      if ((w === "plus" || w === "minus") && bp(10)) {
        at += 1;
        return addLike(left, parse(10), w === "plus" ? 1 : -1);
      }
      if ((w === "times" || w === "x") && bp(20)) {
        at += 1;
        return mulLike(left, parse(20));
      }
      if (w === "multiplied" && isWord("by", 1) && bp(20)) {
        at += 2;
        return mulLike(left, parse(20));
      }
      if (w === "divided" && isWord("by", 1) && bp(20)) {
        at += 2;
        return divLike(left, parse(20));
      }
      if (w === "mod" && bp(20)) {
        at += 1;
        const b = plain(parse(20));
        return num(kit.sub(plain(left), kit.mul(kit.round(div(plain(left), b), 0, "floor"), b)));
      }
      if (w === "to" && isWord("the", 1) && isWord("power", 2) && isWord("of", 3) && bp(40)) {
        at += 4;
        return powLike(left, parse(39));
      }
      if ((w === "permutation" || w === "combination") && bp(20)) {
        at += 1;
        return choose(plain(left), plain(parse(20)), w === "combination");
      }
      if ((w === "permutations" || w === "combinations") && isWord("of", 1) && bp(20)) {
        at += 2;
        return choose(plain(parse(20)), plain(left), w === "combinations");
      }
      if (left.kind === "pct" && (w === "of" || w === "on" || w === "off") && bp(25)) {
        at += 1;
        const base = parse(25);
        if (base.kind !== "num") throw new Fail("percent of");
        const factor = w === "of" ? left.v : w === "on" ? kit.add(one, left.v) : kit.sub(one, left.v);
        return { ...base, v: kit.mul(base.v, factor) };
      }
      if (w === "rounded" && bp(1)) {
        at += 1;
        const mode: Rounding = isWord("down") ? "floor" : isWord("up") ? "ceil" : "half-up";
        if (isWord("down") || isWord("up")) at += 1;
        if (isWord("to") && isWord("nearest", 1)) {
          at += 2;
          return nearest(left, step(), mode);
        }
        return roundTo(left, 0, mode);
      }
      if ((w === "as" || w === "to" || w === "in" || w === "into") && bp(1)) {
        at += 1;
        return convert(left);
      }
      return null;
    }

    function choose(total: T, picked: T, combination: boolean): Value<T> {
      let out = 1n;
      const t = kit.toBigInt(total);
      const k = kit.toBigInt(picked);
      for (let i = 0n; i < k; i += 1n) out *= t - i;
      if (combination) for (let i = 2n; i <= k; i += 1n) out /= i;
      return num(kit.fromInt(out));
    }

    function parse(minBp: number): Value<T> {
      let left = primary();
      for (;;) {
        const next = infix(left, minBp);
        if (next === null) return left;
        left = next;
      }
    }

    const value = parse(0);
    // Words left over after a whole expression are prose, as in `$128 + $45 on clothes`.
    if (tokens.slice(at).some((token) => token.t !== "word")) throw new Fail("left over");
    return value;
  }

  return {
    /** Each line's value, or null for no answer, with variables flowing down the sheet. */
    evaluate(lines: readonly string[]): Shown<T>[] {
      VARS = new Map();
      return lines.map((line) => evaluateLine(line));
    },
  };
}
