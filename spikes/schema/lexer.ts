export type TokenKind = "word" | "quoted" | "string" | "number" | "punct";

export interface Token {
  kind: TokenKind;
  text: string;
  from: number;
  to: number;
  /** A string, quoted name or comment that runs off the end of the source. */
  open?: boolean;
}

const isWordStart = (code: number): boolean => (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95 || code >= 128;
const isDigit = (code: number): boolean => code >= 48 && code <= 57;
const isWordPart = (code: number): boolean => isWordStart(code) || isDigit(code) || code === 36;
const isBlank = (code: number): boolean => code === 32 || code === 9 || code === 10 || code === 13 || code === 12;

const twoCharacter = new Set(["::", "<=", ">=", "<>", "!=", "||", "&&", ":="]);

/** Reads to the closing quote, where a doubled quote stays inside. Returns the end, and whether it closed. */
function quoted(source: string, start: number, quote: string, backslash: boolean): { end: number; closed: boolean } {
  let at = start + 1;
  while (at < source.length) {
    const character = source[at];
    if (backslash && character === "\\") at += 2;
    else if (character !== quote) at += 1;
    else if (source[at + 1] === quote) at += 2;
    else return { end: at + 1, closed: true };
  }
  return { end: source.length, closed: false };
}

/** Comments and blanks produce no token. An unclosed block comment ends the source. */
export function lex(source: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < source.length) {
    const code = source.charCodeAt(at);
    const character = source[at];
    if (isBlank(code)) {
      at += 1;
    } else if (character === "-" && source[at + 1] === "-") {
      const end = source.indexOf("\n", at);
      at = end === -1 ? source.length : end + 1;
    } else if (character === "/" && source[at + 1] === "*") {
      let depth = 1;
      at += 2;
      while (at < source.length && depth > 0) {
        if (source[at] === "/" && source[at + 1] === "*") { depth += 1; at += 2; }
        else if (source[at] === "*" && source[at + 1] === "/") { depth -= 1; at += 2; }
        else at += 1;
      }
    } else if (character === "'") {
      const { end, closed } = quoted(source, at, "'", false);
      tokens.push({ kind: "string", text: source.slice(at, end), from: at, to: end, open: !closed });
      at = end;
    } else if (character === '"') {
      const { end, closed } = quoted(source, at, '"', false);
      tokens.push({ kind: "quoted", text: source.slice(at + 1, closed ? end - 1 : end).replaceAll('""', '"'), from: at, to: end, open: !closed });
      at = end;
    } else if (character === "$" && /^\$[A-Za-z_]*\w*\$/.test(source.slice(at, at + 66))) {
      const tag = /^\$[A-Za-z_]*\w*\$/.exec(source.slice(at, at + 66))?.[0] ?? "$$";
      const close = source.indexOf(tag, at + tag.length);
      const end = close === -1 ? source.length : close + tag.length;
      tokens.push({ kind: "string", text: source.slice(at, end), from: at, to: end, open: close === -1 });
      at = end;
    } else if (isWordStart(code)) {
      // E'...', B'...', X'...' and U&'...' are one string.
      const prefix = /^(?:[EeBbXx]|[Uu]&)'/.exec(source.slice(at, at + 3))?.[0];
      if (prefix) {
        const { end, closed } = quoted(source, at + prefix.length - 1, "'", prefix.toLowerCase() === "e'");
        tokens.push({ kind: "string", text: source.slice(at, end), from: at, to: end, open: !closed });
        at = end;
      } else {
        let end = at + 1;
        while (end < source.length && isWordPart(source.charCodeAt(end))) end += 1;
        tokens.push({ kind: "word", text: source.slice(at, end), from: at, to: end });
        at = end;
      }
    } else if (isDigit(code)) {
      const text = /^\d+(?:\.\d*)?(?:[eE][+-]?\d+)?/.exec(source.slice(at, at + 64))?.[0] ?? character;
      tokens.push({ kind: "number", text, from: at, to: at + text.length });
      at += text.length;
    } else {
      const pair = source.slice(at, at + 2);
      const text = twoCharacter.has(pair) ? pair : character;
      tokens.push({ kind: "punct", text, from: at, to: at + text.length });
      at += text.length;
    }
  }
  return tokens;
}
