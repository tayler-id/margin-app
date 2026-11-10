/** One line's tokens, after strip has taken its Markdown off. */
export type Token =
  /** `digits` is the value in base 10, and `scale` the power of ten a suffix such as k or M adds. */
  /** `ordinal` marks `16th` or `3rd`, which counts only after `nearest` and in a date. */
  | { readonly t: "num"; readonly digits: string; readonly scale: number; readonly notation: boolean; readonly ordinal?: true }
  | { readonly t: "word"; readonly w: string; readonly raw: string }
  | { readonly t: "cur"; readonly code: string }
  | { readonly t: "op"; readonly o: string; readonly spaced: boolean }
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
