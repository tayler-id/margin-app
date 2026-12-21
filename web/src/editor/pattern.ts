import type { Span } from "./highlight";

/**
 * Every match of a find pattern that holds at least one character, or null when the pattern does
 * not compile. The pattern ignores case, and ^ and $ match at the ends of each line.
 */
export function patternMatches(text: string, source: string): RegExpExecArray[] | null {
  if (source === "") return [];
  let pattern: RegExp;
  try {
    pattern = new RegExp(source, "gimu");
  } catch {
    return null;
  }
  return [...text.matchAll(pattern)].filter((match) => match[0] !== "");
}

export const spanOf = (match: RegExpExecArray): Span => ({ from: match.index, to: match.index + match[0].length });

/** The replacement for one match, reading $$, $&, $`, $', $1 to $99 and $<name> as String.prototype.replace reads them. */
export function expand(template: string, match: RegExpExecArray): string {
  const groups = match.length - 1;
  let out = "";
  for (let at = 0; at < template.length; at++) {
    const next = template[at + 1];
    if (template[at] !== "$" || next === undefined) {
      out += template[at];
    } else if (next === "$") {
      out += "$";
      at += 1;
    } else if (next === "&") {
      out += match[0];
      at += 1;
    } else if (next === "`") {
      out += match.input.slice(0, match.index);
      at += 1;
    } else if (next === "'") {
      out += match.input.slice(match.index + match[0].length);
      at += 1;
    } else if (next >= "0" && next <= "9") {
      const two = /^\d\d/.test(template.slice(at + 1)) ? Number(template.slice(at + 1, at + 3)) : 0;
      const one = Number(next);
      if (two >= 1 && two <= groups) {
        out += match[two] ?? "";
        at += 2;
      } else if (one >= 1 && one <= groups) {
        out += match[one] ?? "";
        at += 1;
      } else {
        out += "$";
      }
    } else if (next === "<" && match.groups && template.indexOf(">", at + 2) !== -1) {
      const close = template.indexOf(">", at + 2);
      out += match.groups[template.slice(at + 2, close)] ?? "";
      at = close;
    } else {
      out += "$";
    }
  }
  return out;
}

/** The text with each character a pattern reads as syntax escaped, so the pattern finds the text itself. */
export const escapePattern = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
