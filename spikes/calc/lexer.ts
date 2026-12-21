// Tokens for one line, after the line passes have taken out comments, labels and Markdown.

export type Token =
  | { readonly t: "num"; readonly digits: string; readonly radix: 10 | 2 | 8 | 16; readonly scale: number; readonly notation: boolean }
  | { readonly t: "word"; readonly w: string }
  | { readonly t: "cur"; readonly code: string }
  | { readonly t: "op"; readonly o: string; readonly spaced: boolean }
  | { readonly t: "var"; readonly name: string };

const signs: Record<string, string> = { $: "USD", "€": "EUR", "£": "GBP", "₽": "RUB", "¥": "JPY" };
const generalScales: Record<string, number> = { k: 3, M: 6, G: 9, T: 12 };
const moneyScales: Record<string, number> = { k: 3, K: 3, m: 6, M: 6, B: 9, b: 9, bn: 9, T: 12, t: 12, tn: 12 };
const operators = ["**", "+=", "-=", "+", "-", "−", "–", "×", "*", "/", "÷", "^", "(", ")", ",", "=", "%"];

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
    const sign = Object.keys(signs).find((key) => rest.startsWith(key));
    if (sign !== undefined) {
      out.push({ t: "cur", code: signs[sign] as string });
      at += sign.length;
      continue;
    }
    const based = /^0([xbo])_?([0-9a-f_]+)/i.exec(rest);
    if (based) {
      const radix = ({ x: 16, b: 2, o: 8 } as const)[(based[1] as string).toLowerCase() as "x" | "b" | "o"];
      out.push({ t: "num", digits: (based[2] as string).replaceAll("_", ""), radix, scale: 0, notation: false });
      at += based[0].length;
      continue;
    }
    const decimal = /^(?:\d[\d_]*(?:,\d{3}(?!\d))*(?:\.\d+)?|\.\d+)/.exec(rest);
    if (decimal) {
      at += decimal[0].length;
      const money = out.at(-1)?.t === "cur";
      const suffix = /^(bn|tn|[kKmMbBgGtT])(?![A-Za-z])/.exec(line.slice(at));
      const table = money ? moneyScales : generalScales;
      const scale = suffix ? table[suffix[1] as string] : undefined;
      if (suffix && scale !== undefined) at += (suffix[1] as string).length;
      out.push({ t: "num", digits: decimal[0].replaceAll(",", "").replaceAll("_", ""), radix: 10, scale: scale ?? 0, notation: scale !== undefined });
      continue;
    }
    const word = /^[A-Za-zπ°²µ][A-Za-z0-9°²µ']*/.exec(rest);
    if (word) {
      out.push({ t: "word", w: word[0] === "π" ? "pi" : word[0].toLowerCase() });
      at += word[0].length;
      continue;
    }
    const op = operators.find((o) => rest.startsWith(o));
    if (op !== undefined) {
      const spaced = at > 0 && /\s/.test(line[at - 1] as string);
      out.push({ t: "op", o: op === "−" || op === "–" ? "-" : op === "×" ? "*" : op === "÷" ? "/" : op === "**" ? "^" : op, spaced });
      at += op.length;
      continue;
    }
    at += 1;
  }
  return out;
}
