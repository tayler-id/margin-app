/** One line's tokens, after strip has taken its Markdown off. */
export type Token =
  /** `digits` is the value in base 10, and `scale` the power of ten a suffix such as k or M adds. */
  | { readonly t: "num"; readonly digits: string; readonly scale: number; readonly notation: boolean }
  | { readonly t: "word"; readonly w: string; readonly raw: string }
  | { readonly t: "cur"; readonly code: string }
  | { readonly t: "op"; readonly o: string; readonly spaced: boolean }
  /** A character no rule reads, which counts as prose. */
  | { readonly t: "mark" };

const signs: readonly (readonly [string, string])[] = [
  ["US$", "USD"],
  ["$", "USD"],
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

export function lex(line: string): Token[] {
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
    const based = /^0([xbo])([0-9a-f]+)\b/i.exec(rest);
    if (based) {
      const prefix = radixes[(based[1] ?? "").toLowerCase()] ?? "";
      let digits: string | null = null;
      try {
        digits = BigInt(`${prefix}${based[2] ?? ""}`).toString();
      } catch {
        digits = null;
      }
      if (digits !== null) {
        out.push({ t: "num", digits, scale: 0, notation: false });
        at += based[0].length;
        continue;
      }
    }
    const decimal = /^(?:\d+(?:,\d{3}(?!\d))*(?:\.\d+)?|\.\d+)/.exec(rest);
    if (decimal) {
      at += decimal[0].length;
      const table = out.at(-1)?.t === "cur" ? moneyScales : scales;
      const suffix = /^(bn|tn|[a-zA-Z])(?![A-Za-z])/.exec(line.slice(at))?.[1];
      const scale = suffix === undefined ? undefined : table[suffix];
      if (suffix !== undefined && scale !== undefined) at += suffix.length;
      out.push({ t: "num", digits: decimal[0].replaceAll(",", ""), scale: scale ?? 0, notation: scale !== undefined });
      continue;
    }
    const word = /^(?:[A-Za-zπ][A-Za-z0-9π]*|°[CFcf](?![A-Za-z])|°)/.exec(rest);
    if (word) {
      out.push({ t: "word", w: word[0] === "π" ? "pi" : word[0].toLowerCase(), raw: word[0] });
      at += word[0].length;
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
