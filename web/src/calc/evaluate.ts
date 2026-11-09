import * as d from "./decimal";
import type { Decimal } from "./decimal";
import { formatMoney, formatNumber } from "./format";
import { lex, type Token } from "./lexer";
import type { Scope } from "./scope";
import { strip } from "./strip";

/** `written` keeps the notation a line wrote, such as `$2k`, for the answer. */
export type Value =
  | { readonly kind: "number"; readonly value: Decimal; readonly written: boolean }
  | { readonly kind: "money"; readonly amount: Decimal; readonly currency: string; readonly written: boolean };

/** `uses` lists the lines this one read through `prev`. */
export type LineResult = { readonly kind: "answer"; readonly value: Value; readonly shown: string; readonly uses: readonly number[] } | { readonly kind: "none" };

export interface Env {
  readonly locale: string;
  readonly format: { readonly notation: boolean };
}

/** A line Margin cannot read, which shows no answer. */
class Unreadable extends Error {}

const number = (value: Decimal, written = false): Value => ({ kind: "number", value, written });
const amountOf = (value: Value): Decimal => (value.kind === "number" ? value.value : value.amount);
const withAmount = (like: Value, amount: Decimal): Value => (like.kind === "money" ? { ...like, amount } : { ...like, value: amount });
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
  return money ? { kind: "money", amount, currency: money.currency, written: written(a, b) } : number(amount, written(a, b));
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
const logBase = (x: Decimal, base: Decimal) => exact(d.fromNumber(Math.log(d.toNumber(x)) / Math.log(d.toNumber(base))));
const pi = d.parseDecimal("3.14159265358979323846264338327950288") ?? d.zero;
const eValue = d.parseDecimal("2.71828182845904523536028747135266250") ?? d.zero;
const degree = exact(d.div(pi, d.fromInt(180n)));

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

/** Sentences such as `6 is to 60 as 8 is to what`: literal words, with `$` for an expression. */
const sentences: readonly (readonly [readonly string[], (slots: Value[]) => Value])[] = [
  [["$", "is", "to", "$", "as", "$", "is", "to", "what"], ([a, b, c]) => proportion(c, b, a)],
  [["$", "is", "to", "$", "as", "what", "is", "to", "$"], ([a, b, x]) => proportion(x, a, b)],
  [["$", "is", "$", "to", "what", "power"], ([a, b]) => number(logBase(amountOf(need(a)), amountOf(need(b))))],
  [["$", "is", "$", "to", "the", "what", "power"], ([a, b]) => number(logBase(amountOf(need(a)), amountOf(need(b))))],
];

function need(value: Value | undefined): Value {
  if (value === undefined) throw new Unreadable("missing slot");
  return value;
}

/** z × y ÷ x, the unknown in `x is to y as z is to what`. */
function proportion(z: Value | undefined, y: Value | undefined, x: Value | undefined): Value {
  const scale = exact(d.div(amountOf(need(y)), amountOf(need(x))));
  return withAmount(need(z), d.mul(amountOf(need(z)), scale));
}

function isWord(token: Token | undefined, word: string): boolean {
  return token?.t === "word" && token.w === word;
}

/** Slot runs for a sentence that fits the whole line, or null. */
function fit(pattern: readonly string[], p: number, tokens: readonly Token[], at: number): Token[][] | null {
  if (p === pattern.length) return at === tokens.length ? [] : null;
  const part = pattern[p];
  if (part !== "$") return isWord(tokens[at], part ?? "") ? fit(pattern, p + 1, tokens, at + 1) : null;
  for (let end = at + 1; end <= tokens.length; end += 1) {
    const rest = fit(pattern, p + 1, tokens, end);
    if (rest !== null) return [tokens.slice(at, end), ...rest];
  }
  return null;
}

/** A Pratt parser that works the value out as it reads. Binding powers, low to high: `as` 1, `|` and `xor` 4, `&` 6, shifts 8, `and` 9, `+` 10, `×` 20, unary 30, `^` 40. */
function expression(tokens: readonly Token[]): Value {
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
    if (token.t === "op") {
      if (token.o === "-") {
        const inner = parse(30);
        return withAmount(inner, d.neg(amountOf(inner)));
      }
      if (token.o === "+") return parse(30);
      if (token.o === "(") {
        const inner = parse(0);
        expect(")");
        return inner;
      }
      throw new Unreadable(`operator ${token.o}`);
    }
    if (token.t === "cur") {
      const amount = primary();
      if (amount.kind !== "number") throw new Unreadable("money twice");
      return { kind: "money", amount: amount.value, currency: token.code, written: amount.written };
    }
    if (token.t === "num") {
      let value = d.mul(exact(d.parseDecimal(token.digits)), d.fromInt(10n ** BigInt(token.scale)));
      const next = peek();
      const scaleWord = next?.t === "word" ? scaleWords[next.w] : undefined;
      if (scaleWord !== undefined) {
        value = d.mul(value, d.fromInt(10n ** scaleWord));
        at += 1;
      }
      if (word("°") || word("degrees") || word("degree")) {
        at += 1;
        return number(d.mul(value, degree));
      }
      return number(value, token.notation);
    }
    if (token.t !== "word") throw new Unreadable("a mark");
    const w = token.w;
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
    if (w === "midpoint" && word("between")) {
      at += 1;
      const a = parse(9);
      expect("and");
      const b = parse(9);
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
    if (fn) return number(fn(amountOf(op("(") ? primary() : parse(40))));
    throw new Unreadable(`word ${w}`);
  }

  /** The value after `as`, `to`, `in` or `into`. */
  function convert(value: Value): Value {
    if (word("number") || word("decimal") || word("dec")) {
      at += 1;
      return number(amountOf(value), value.written);
    }
    throw new Unreadable("conversion");
  }

  function infix(left: Value, minBp: number): Value | null {
    const token = peek();
    if (token === undefined) return null;
    const binds = (bp: number) => bp > minBp;
    const binary = (count: number, bp: number, f: (x: Decimal, y: Decimal) => Decimal, rightBp = bp) => {
      at += count;
      return combine(left, parse(rightBp), f);
    };
    const bits = (count: number, bp: number, f: (x: bigint, y: bigint) => bigint) => {
      at += count;
      return whole(f(integer(left), integer(parse(bp))));
    };
    if (token.t === "op") {
      const o = token.o;
      if ((o === "+" || o === "-") && binds(10)) return binary(1, 10, o === "+" ? d.add : d.sub);
      if (o === "*" && binds(20)) return binary(1, 20, d.mul);
      if (o === "/" && binds(20)) return binary(1, 20, (x, y) => exact(d.div(x, y)));
      if (o === "^" && binds(40)) return binary(1, 40, power, 39);
      if (o === "(" && binds(20)) return combine(left, primary(), d.mul);
      if (o === "&" && binds(6)) return bits(1, 6, (x, y) => x & y);
      if (o === "|" && binds(4)) return bits(1, 4, (x, y) => x | y);
      if (o === "<<" && binds(8)) return bits(1, 8, (x, y) => x << y);
      if (o === ">>" && binds(8)) return bits(1, 8, (x, y) => x >> y);
      return null;
    }
    if (token.t !== "word") return null;
    const w = token.w;
    if ((w === "plus" || w === "with") && binds(10)) return binary(1, 10, d.add);
    if (w === "and" && binds(9)) return binary(1, 9, d.add);
    if ((w === "minus" || w === "subtract" || w === "without") && binds(10)) return binary(1, 10, d.sub);
    if ((w === "times" || w === "mul") && binds(20)) return binary(1, 20, d.mul);
    if (w === "multiplied" && word("by", 1) && binds(20)) return binary(2, 20, d.mul);
    if ((w === "divided" || w === "divide") && binds(20)) return binary(word("by", 1) ? 2 : 1, 20, (x, y) => exact(d.div(x, y)));
    if (w === "mod" && binds(20)) return binary(1, 20, (x, y) => d.sub(x, d.mul(d.round(exact(d.div(x, y)), 0, "floor"), y)));
    if (w === "xor" && binds(4)) return bits(1, 4, (x, y) => x ^ y);
    if (w === "to" && word("the", 1) && word("power", 2) && word("of", 3) && binds(40)) return binary(4, 40, power, 39);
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

  const value = parse(0);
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
  ...["remainder", "is", "what", "pi", "e", "°", "degrees", "degree"],
]);
/** Words that can open an expression, so they are never skipped to find a shorter one. */
const openers = new Set([...Object.keys(functions), "half", "square", "cube", "root", "larger", "greater", "smaller", "lesser", "midpoint", "gcd", "lcm", "clamp", "remainder", "pi", "e"]);

/**
 * The text a line's calculation reads, as D3 says: nothing for a heading, and no label, nothing
 * after `//`, and no "quoted" text.
 */
function readable(line: string): string | null {
  let text = strip(line);
  if (/^\s*#{1,6}(?:\s|$)/.test(text)) return null;
  const slashes = text.indexOf("//");
  if (slashes >= 0) text = text.slice(0, slashes);
  text = text.replace(/"[^"]*"|“[^”]*”/g, " ");
  // A label needs a colon and a space, so 14:45 stays a time.
  const label = /^[^:]*:\s/.exec(text);
  return label ? text.slice(label[0].length) : text;
}

/** Tokens with prose taken out: a parenthesis that holds a word Margin does not read, such words, and stray marks. */
function withoutProse(tokens: readonly Token[]): Token[] {
  const out: Token[] = [];
  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at];
    if (token === undefined || token.t === "mark" || (token.t === "word" && !vocabulary.has(token.w))) continue;
    if (token.t === "op" && token.o === "(") {
      const close = tokens.findIndex((other, k) => k > at && other.t === "op" && other.o === ")");
      const inside = close < 0 ? [] : tokens.slice(at + 1, close);
      const before = out.at(-1);
      const call = before?.t === "word" && before.w in functions;
      if (!call && inside.some((other) => other.t === "word" && !vocabulary.has(other.w))) {
        at = close;
        continue;
      }
    }
    out.push(token);
  }
  return out;
}

/** A line's expression, with words left over at its end read as prose. */
function readTokens(tokens: readonly Token[]): Value {
  for (const [pattern, make] of sentences) {
    const slots = fit(pattern, 0, tokens, 0);
    if (slots) return make(slots.map(expression));
  }
  let end = tokens.length;
  while (end > 0 && tokens[end - 1]?.t === "word") {
    try {
      return expression(tokens.slice(0, end));
    } catch (error) {
      if (!(error instanceof Unreadable)) throw error;
    }
    end -= 1;
  }
  return expression(tokens.slice(0, end));
}

function read(line: string): Value | null {
  const text = readable(line);
  if (text === null) return null;
  const tokens = withoutProse(lex(text));
  // A leading word that cannot open an expression, such as `is` in `Boing is $386.8M`, is skipped.
  for (let start = 0; start < tokens.length; start += 1) {
    try {
      return readTokens(tokens.slice(start));
    } catch (error) {
      if (!(error instanceof Unreadable)) throw error;
    }
    const first = tokens[start];
    if (first?.t !== "word" || openers.has(first.w)) return null;
  }
  return null;
}

function shown(value: Value, env: Env): string {
  return value.kind === "money" ? formatMoney(value.amount, value.currency, value.written, env.format) : formatNumber(value.value, value.written, env.format);
}

/** Each line's result. Lines outside every scope, and lines Margin cannot read, show no answer. */
export function evaluate(lines: readonly string[], scopes: readonly Scope[], env: Env): LineResult[] {
  const results: LineResult[] = lines.map(() => ({ kind: "none" }));
  for (const scope of scopes) {
    for (let index = scope.from; index < Math.min(scope.to, lines.length); index += 1) {
      const value = read(lines[index] ?? "");
      if (value !== null) results[index] = { kind: "answer", value, shown: shown(value, env), uses: [] };
    }
  }
  return results;
}
