/** One line's tokens, after strip has taken its Markdown off. */
export type Token =
  /** `digits` is the value in base 10, and `scale` the power of ten a suffix such as k or M adds. */
  /** `ordinal` marks `16th` or `3rd`, which counts only after `nearest` and in a date. */
  | { readonly t: "num"; readonly digits: string; readonly scale: number; readonly notation: boolean; readonly ordinal?: true }
  | { readonly t: "word"; readonly w: string; readonly raw: string }
  | { readonly t: "cur"; readonly code: string }
  /** `fraction` marks the bracket the lexer puts around a written fraction, which a unit may follow. */
  | { readonly t: "op"; readonly o: string; readonly spaced: boolean; readonly fraction?: true }
  /** A clock time written with am or pm, as 7:45am or 6pm, in 24-hour terms. */
  | { readonly t: "clock"; readonly h: number; readonly m: number }
  /** A numeric date with a four-digit year: `a` and `b` in the order written, or month and day for ISO. */
  | { readonly t: "date"; readonly a: number; readonly b: number; readonly y: number; readonly iso: boolean }
  /** A character no rule reads, which counts as prose. */
  | { readonly t: "mark" };

const signs: readonly (readonly [string, string])[] = [
  ["US$", "USD"],
  ["NZ$", "NZD"],
  ["HK$", "HKD"],
  ["C$", "CAD"],
  ["A$", "AUD"],
  ["R$", "BRL"],
  ["$", "USD"],
  ["₹", "INR"],
  ["₩", "KRW"],
  ["₺", "TRY"],
  ["₴", "UAH"],
  ["₪", "ILS"],
  ["€", "EUR"],
  ["£", "GBP"],
  ["₽", "RUB"],
  ["¥", "JPY"],
];
// One-letter scales are case-sensitive, since m is a meter and K a kelvin, as Numi's wiki says.
const scales: Readonly<Record<string, number>> = { k: 3, M: 6, G: 9, T: 12 };
const moneyScales: Readonly<Record<string, number>> = { k: 3, K: 3, m: 6, M: 6, B: 9, b: 9, bn: 9, T: 12, t: 12, tn: 12 };
const operators = ["**", "<<", ">>", "+", "-", "−", "–", "×", "*", "/", "÷", "^", "(", ")", ",", "=", "%", "&", "|"];
const same: Readonly<Record<string, string>> = { "−": "-", "–": "-", "×": "*", "÷": "/", "**": "^" };
const radixes: Readonly<Record<string, string>> = { x: "0x", b: "0b", o: "0o" };

/** The marks a region writes between thousands and before decimals. */
export interface Marks {
  readonly group: string;
  readonly decimal: string;
}

const escaped = (mark: string) => mark.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const patterns = new Map<string, RegExp>();

/** Unicode's fraction characters, as numerator and denominator (issue #7). */
/** The root signs, read as the functions the words name, so `√16` is `sqrt 16`. */
const roots: Readonly<Record<string, string>> = { "√": "sqrt", "∛": "cbrt" };

const vulgar: Readonly<Record<string, readonly [number, number]>> = {
  "½": [1, 2], "⅓": [1, 3], "⅔": [2, 3], "¼": [1, 4], "¾": [3, 4], "⅕": [1, 5], "⅖": [2, 5], "⅗": [3, 5], "⅘": [4, 5],
  "⅙": [1, 6], "⅚": [5, 6], "⅐": [1, 7], "⅛": [1, 8], "⅜": [3, 8], "⅝": [5, 8], "⅞": [7, 8], "⅑": [1, 9], "⅒": [1, 10],
};

/**
 * A whole number and a fraction are one number when the decimal ends, as 1 1/2 is 1.5, so a unit
 * after it binds as it does to 1.5. Otherwise, and for a fraction alone, the tokens of
 * `(whole + n/d)` or `(n/d)`, so a third stays exact.
 */
function fractionTokens(whole: string | undefined, n: number, d: number): Token[] {
  const num = (digits: string): Token => ({ t: "num", digits, scale: 0, notation: false });
  const top = BigInt(whole ?? "0") * BigInt(d) + BigInt(n);
  // A lone fraction stays a fraction, since `of` takes a fraction and not a plain number.
  for (let places = 0, scale = 1n; whole !== undefined && places <= 6; places += 1, scale *= 10n) {
    if (scale % BigInt(d) !== 0n) continue;
    const digits = (top * (scale / BigInt(d))).toString().padStart(places + 1, "0");
    return [num(places === 0 ? digits : `${digits.slice(0, -places)}.${digits.slice(-places)}`)];
  }
  const op = (o: string): Token => ({ t: "op", o, spaced: false });
  return [{ t: "op", o: "(", spaced: false, fraction: true }, ...(whole === undefined ? [] : [num(whole), op("+")]), num(String(n)), op("/"), num(String(d)), op(")")];
}

/** A number in the region's marks, built once per pair of marks. */
function numberPattern(marks: Marks): RegExp {
  const key = `${marks.group}|${marks.decimal}`;
  let made = patterns.get(key);
  if (made === undefined) {
    made = new RegExp(`^(?:\\d[\\d_]*(?:${escaped(marks.group)}\\d{3}(?!\\d))*(?:${escaped(marks.decimal)}\\d+)?|${escaped(marks.decimal)}\\d+)`);
    patterns.set(key, made);
  }
  return made;
}

export function lex(line: string, marks: Marks = { group: ",", decimal: "." }): Token[] {
  // A number: digits with _ or the region's group mark between thousands, then its decimal mark.
  const decimalPattern = numberPattern(marks);
  const out: Token[] = [];
  let at = 0;
  while (at < line.length) {
    const rest = line.slice(at);
    const space = /^\s+/.exec(rest);
    if (space) {
      at += space[0].length;
      continue;
    }
    const root = roots[rest[0] ?? ""];
    if (root) {
      out.push({ t: "word", w: root, raw: rest[0] ?? "" });
      at += 1;
      continue;
    }
    const alone = vulgar[rest[0] ?? ""];
    if (alone) {
      out.push(...fractionTokens(undefined, alone[0], alone[1]));
      at += 1;
      continue;
    }
    const sign = signs.find(([text]) => rest.startsWith(text));
    if (sign) {
      out.push({ t: "cur", code: sign[1] });
      at += sign[0].length;
      continue;
    }
    const clock = /^(\d{1,2})(?::(\d{2}))?\s?([ap])\.?m\.?(?![A-Za-z])/i.exec(rest);
    if (clock && Number(clock[1]) >= 1 && Number(clock[1]) <= 12 && Number(clock[2] ?? "0") < 60) {
      const hour = Number(clock[1]) % 12 + ((clock[3] ?? "").toLowerCase() === "p" ? 12 : 0);
      out.push({ t: "clock", h: hour, m: Number(clock[2] ?? "0") });
      at += clock[0].length;
      continue;
    }
    const iso = /^(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(rest);
    if (iso) {
      out.push({ t: "date", a: Number(iso[2]), b: Number(iso[3]), y: Number(iso[1]), iso: true });
      at += iso[0].length;
      continue;
    }
    // Only with a four-digit year, so 20/200/5 stays a division.
    const numeric = /^(\d{1,2})([/.])(\d{1,2})\2(\d{4})(?!\d)/.exec(rest);
    if (numeric) {
      out.push({ t: "date", a: Number(numeric[1]), b: Number(numeric[3]), y: Number(numeric[4]), iso: false });
      at += numeric[0].length;
      continue;
    }
    const based = /^0([xbo])_?([0-9a-f][0-9a-f_]*)\b/i.exec(rest);
    if (based) {
      const prefix = radixes[(based[1] ?? "").toLowerCase()] ?? "";
      let digits: string | null = null;
      try {
        digits = BigInt(`${prefix}${(based[2] ?? "").replaceAll("_", "")}`).toString();
      } catch {
        digits = null;
      }
      if (digits !== null) {
        out.push({ t: "num", digits, scale: 0, notation: false });
        at += based[0].length;
        continue;
      }
    }
    const decimal = decimalPattern.exec(rest);
    if (decimal) {
      at += decimal[0].length;
      let digits = decimal[0].replaceAll("_", "").replaceAll(marks.group, "").replace(marks.decimal, ".");
      // Numi's `5 300` and a French `1 234,5` typed with a plain space: one to three digits, then groups of exactly three.
      const spaced = /^ (\d{3})(?![\d_])/;
      if (/^\d{1,3}$/.test(digits)) {
        let joined = false;
        for (let group = spaced.exec(line.slice(at)); group; group = spaced.exec(line.slice(at))) {
          digits += group[1] ?? "";
          at += group[0].length;
          joined = true;
        }
        const fraction = joined ? new RegExp(`^${escaped(marks.decimal)}(\\d+)`).exec(line.slice(at)) : null;
        if (fraction) {
          digits += `.${fraction[1] ?? ""}`;
          at += fraction[0].length;
        }
      }
      const ordinal = /^\d+$/.test(digits) ? /^(?:st|nd|rd|th)(?![A-Za-z])/i.exec(line.slice(at)) : null;
      if (ordinal) {
        at += ordinal[0].length;
        out.push({ t: "num", digits, scale: 0, notation: false, ordinal: true });
        continue;
      }
      // `1e3` and `5.3e-2`, as a scientific answer writes them.
      const exponent = /^[eE]([+-]?\d+)(?![A-Za-z0-9_])/.exec(line.slice(at));
      if (exponent) {
        at += exponent[0].length;
        out.push({ t: "num", digits, scale: Number(exponent[1]), notation: false });
        continue;
      }
      // A mixed number, `1 1/2`, or a fraction character after a whole number, `1½`, is the whole
      // number plus the fraction, as Soulver reads `1 1/2 pounds` (issues #7, #9). Only a proper
      // fraction of up to three digits each, so a date such as 1 12/2026 is never one.
      const whole = /^\d+$/.test(digits);
      const mixed = whole ? /^ (\d{1,3})\/(\d{1,3})(?![\d/.:])/.exec(line.slice(at)) : null;
      if (mixed && Number(mixed[1]) < Number(mixed[2])) {
        out.push(...fractionTokens(digits, Number(mixed[1]), Number(mixed[2])));
        at += mixed[0].length;
        continue;
      }
      // A proper fraction written alone before a word, `1/3 cup`, is that much of what follows, as
      // `1 1/3 cups` is, and not 1 divided by 3 cups. After a currency it stays a price, `$10/2 kg`.
      const lone = whole && digits.length <= 3 && out.at(-1)?.t !== "cur" ? /^\/(\d{1,3})(?![\d/.:])(?= ?[A-Za-z])/.exec(line.slice(at)) : null;
      if (lone && Number(digits) < Number(lone[1])) {
        out.push(...fractionTokens(undefined, Number(digits), Number(lone[1])));
        at += lone[0].length;
        continue;
      }
      const glyph = whole ? vulgar[line[at] ?? ""] : undefined;
      if (glyph) {
        out.push(...fractionTokens(digits, glyph[0], glyph[1]));
        at += 1;
        continue;
      }
      const table = out.at(-1)?.t === "cur" ? moneyScales : scales;
      const suffix = /^(bn|tn|[a-zA-Z])(?![A-Za-z])/.exec(line.slice(at))?.[1];
      const scale = suffix === undefined ? undefined : table[suffix];
      if (suffix !== undefined && scale !== undefined) at += suffix.length;
      out.push({ t: "num", digits, scale: scale ?? 0, notation: scale !== undefined });
      continue;
    }
    const word = /^(?:[A-Za-zπ][A-Za-z0-9π]*|[°º][CFcf](?![A-Za-z])|°)/.exec(rest);
    if (word) {
      out.push({ t: "word", w: word[0] === "π" ? "pi" : word[0].toLowerCase(), raw: word[0] });
      at += word[0].length;
      continue;
    }
    // Soulver's `@ 80 RUB/EUR` is `at`.
    if (rest.startsWith("@")) {
      out.push({ t: "word", w: "at", raw: "@" });
      at += 1;
      continue;
    }
    const op = operators.find((o) => rest.startsWith(o));
    if (op !== undefined) {
      out.push({ t: "op", o: same[op] ?? op, spaced: at > 0 && /\s/.test(line[at - 1] ?? "") });
      at += op.length;
      continue;
    }
    out.push({ t: "mark" });
    at += 1;
  }
  return out;
}
