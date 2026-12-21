export type TokenKind = "word" | "quoted" | "string" | "number" | "punct";

export interface Token {
  kind: TokenKind;
  text: string;
  from: number;
  to: number;
  /** A string or quoted name that runs off the end of its block. */
  open?: boolean;
  /** A word in upper case, once, since the parser compares each word many times. */
  upper?: string;
}

const isWordStart = (code: number): boolean => (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95 || code >= 128;
const isDigit = (code: number): boolean => code >= 48 && code <= 57;
const isWordPart = (code: number): boolean => isWordStart(code) || isDigit(code) || code === 36;
const isBlank = (code: number): boolean => code === 32 || code === 9 || code === 10 || code === 13 || code === 12;

const twoCharacter = new Set(["::", "<=", ">=", "<>", "!=", "||", "&&", ":="]);
const dollarTag = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/;

/** Reads to the closing quote, where a doubled quote stays inside. */
function quoted(source: string, start: number, end: number, quote: string, backslash: boolean): { end: number; closed: boolean } {
  let at = start + 1;
  while (at < end) {
    const character = source[at];
    if (backslash && character === "\\") at += 2;
    else if (character !== quote) at += 1;
    else if (source[at + 1] === quote && at + 1 < end) at += 2;
    else return { end: at + 1, closed: true };
  }
  return { end, closed: false };
}

/** How long a string's prefix is, counting its opening quote, or 0. This runs on every word. */
function stringPrefix(source: string, at: number, end: number): number {
  const character = source[at];
  if (source[at + 1] === "'" && at + 1 < end && (character === "E" || character === "e" || character === "B" || character === "b" || character === "X" || character === "x")) return 2;
  if ((character === "U" || character === "u") && source[at + 1] === "&" && source[at + 2] === "'" && at + 2 < end) return 3;
  return 0;
}

/**
 * Tokens from `start` to `end` with offsets into `source`. Comments and blanks produce none.
 * `ended.comment` is set when `end` falls inside a comment, which only this reading can tell from
 * two hyphens in a string.
 */
/** `mysql` reads a backslash in a string as an escape, as MySQL does unless NO_BACKSLASH_ESCAPES is set (M51.F2). */
export function lex(source: string, start = 0, end = source.length, ended?: { comment: boolean }, mysql = false): Token[] {
  const tokens: Token[] = [];
  let at = start;
  while (at < end) {
    const code = source.charCodeAt(at);
    const character = source[at] ?? "";
    if (isBlank(code)) {
      at += 1;
    } else if (character === "-" && source[at + 1] === "-") {
      const line = source.indexOf("\n", at);
      const open = line === -1 || line >= end;
      if (open && ended) ended.comment = true;
      at = open ? end : line + 1;
    } else if (character === "/" && source[at + 1] === "*") {
      let depth = 1;
      at += 2;
      while (at < end && depth > 0) {
        if (source[at] === "/" && source[at + 1] === "*") {
          depth += 1;
          at += 2;
        } else if (source[at] === "*" && source[at + 1] === "/") {
          depth -= 1;
          at += 2;
        } else at += 1;
      }
      if (depth > 0 && ended) ended.comment = true;
    } else if (character === "'") {
      const found = quoted(source, at, end, "'", mysql);
      tokens.push({ kind: "string", text: source.slice(at, found.end), from: at, to: found.end, open: !found.closed });
      at = found.end;
    } else if (character === '"') {
      const found = quoted(source, at, end, '"', false);
      tokens.push({ kind: "quoted", text: source.slice(at + 1, found.closed ? found.end - 1 : found.end).replaceAll('""', '"'), from: at, to: found.end, open: !found.closed });
      at = found.end;
    } else if (character === "`") {
      // MySQL writes a name in backticks, and PostgreSQL has no other use for one (M24.393).
      const found = quoted(source, at, end, "`", false);
      tokens.push({ kind: "quoted", text: source.slice(at + 1, found.closed ? found.end - 1 : found.end).replaceAll("``", "`"), from: at, to: found.end, open: !found.closed });
      at = found.end;
    } else if (character === "$" && dollarTag.test(source.slice(at, Math.min(at + 66, end)))) {
      const tag = dollarTag.exec(source.slice(at, Math.min(at + 66, end)))?.[0] ?? "$$";
      const close = source.indexOf(tag, at + tag.length);
      const closed = close !== -1 && close + tag.length <= end;
      const stop = closed ? close + tag.length : end;
      tokens.push({ kind: "string", text: source.slice(at, stop), from: at, to: stop, open: !closed });
      at = stop;
    } else if (isWordStart(code)) {
      // E'...', B'...', X'...' and U&'...' are each one string.
      const prefix = stringPrefix(source, at, end);
      if (prefix > 0) {
        const found = quoted(source, at + prefix - 1, end, "'", character === "E" || character === "e");
        tokens.push({ kind: "string", text: source.slice(at, found.end), from: at, to: found.end, open: !found.closed });
        at = found.end;
      } else {
        let stop = at + 1;
        while (stop < end && isWordPart(source.charCodeAt(stop))) stop += 1;
        const text = source.slice(at, stop);
        tokens.push({ kind: "word", text, from: at, to: stop, upper: text.toUpperCase() });
        at = stop;
      }
    } else if (isDigit(code)) {
      const text = /^\d+(?:\.\d*)?(?:[eE][+-]?\d+)?/.exec(source.slice(at, Math.min(at + 64, end)))?.[0] ?? character;
      tokens.push({ kind: "number", text, from: at, to: at + text.length });
      at += text.length;
    } else {
      const pair = source.slice(at, Math.min(at + 2, end));
      const text = twoCharacter.has(pair) ? pair : character;
      tokens.push({ kind: "punct", text, from: at, to: at + text.length });
      at += text.length;
    }
  }
  return tokens;
}
