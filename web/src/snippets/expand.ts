import type { SnippetPart, VariableName } from "./parse";

export interface StopRange {
  readonly from: number;
  readonly to: number;
}

/** One tab stop of an expanded snippet: every place its field prints, as offsets into the text. */
export interface Stop {
  readonly index: number;
  readonly ranges: readonly StopRange[];
  readonly choices?: readonly string[];
}

export interface Expansion {
  readonly text: string;
  /** In the order Tab visits them: by number, with `$0` last. */
  readonly stops: readonly Stop[];
}

/**
 * The text a snippet inserts and where its fields are (M18.2). Every place a field's number appears
 * prints the first default given for it, so linked fields start equal. With no `$0` the last stop
 * is the end of the text. Each line after the first starts with `prefix`, and every line end is `\n`.
 */
export function expandSnippet(parts: readonly SnippetPart[], values: Readonly<Record<VariableName, string>>, prefix = ""): Expansion {
  const defaults = new Map<number, string>();
  const choices = new Map<number, readonly string[]>();
  for (const part of parts) {
    if (part.kind !== "field") continue;
    if (part.default !== "" && !defaults.has(part.index)) defaults.set(part.index, part.default);
    if (part.choices && !choices.has(part.index)) choices.set(part.index, part.choices);
  }
  let text = "";
  // The editor counts a line end as one character. A \r\n from a file or the clipboard would put
  // every stop after it too far along, so each line end prints as \n here, whatever brought it.
  const print = (piece: string): void => {
    text += piece.replace(/\r\n?/g, "\n").replaceAll("\n", `\n${prefix}`);
  };
  const ranges = new Map<number, StopRange[]>();
  for (const part of parts) {
    if (part.kind === "text") print(part.text);
    else if (part.kind === "variable") print(values[part.name]);
    else {
      const from = text.length;
      print(defaults.get(part.index) ?? "");
      ranges.set(part.index, [...(ranges.get(part.index) ?? []), { from, to: text.length }]);
    }
  }
  const stop = (index: number): Stop => {
    const offered = choices.get(index);
    return { index, ranges: ranges.get(index) ?? [{ from: text.length, to: text.length }], ...(offered ? { choices: offered } : {}) };
  };
  const numbered = [...ranges.keys()].filter((index) => index !== 0).sort((a, b) => a - b);
  return { text, stops: [...numbered, 0].map(stop) };
}

/**
 * What each later line of a snippet starts with, so the snippet stays inside the block its first
 * line is in. `lineBefore` is the line's text up to where the snippet goes. Indentation and quote
 * marks are kept, and a list marker becomes spaces of its width.
 */
export function continuationPrefix(lineBefore: string): string {
  let prefix = "";
  for (let rest = lineBefore; ; ) {
    const kept = /^(?:[ \t]+|>)/.exec(rest)?.[0];
    const marker = /^(?:[-*+]|\d{1,9}[.)])[ \t]+/.exec(rest)?.[0];
    const taken = kept ?? marker;
    if (taken === undefined) return prefix;
    prefix += kept ?? " ".repeat(taken.length);
    rest = rest.slice(taken.length);
  }
}
