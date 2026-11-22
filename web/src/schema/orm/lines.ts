import type { NameKey, NameRef, Span } from "../model";

/** One line of a block with its offsets in the note, the text without its line break. */
export interface Line {
  text: string;
  from: number;
  to: number;
}

/** The block's lines, each with where it starts and ends in the note. */
export function linesOf(note: string, from: number, to: number): Line[] {
  const lines: Line[] = [];
  let at = from;
  while (at < to) {
    const end = note.indexOf("\n", at);
    const stop = end === -1 || end > to ? to : end;
    lines.push({ text: note.slice(at, stop), from: at, to: stop });
    at = stop + 1;
  }
  return lines;
}

/** An ORM writes each name as the database will hold it, so it folds as a quoted SQL name does. */
export function nameKey(name: string): NameKey {
  return (name.includes(".") ? `"${name.replaceAll('"', '""')}"` : name) as NameKey;
}

export function nameRef(name: string, span: Span): NameRef {
  return { name, key: nameKey(name), span };
}

/** The line from its first character to its last that is not a space. */
export function trimmed(line: Line): Span {
  const start = line.text.length - line.text.trimStart().length;
  return { from: line.from + start, to: line.from + line.text.trimEnd().length };
}

/** Where `part` stands in the line, from `after` in it, or the whole line when it is not there. */
export function spanIn(line: Line, part: string, after = 0): Span {
  const at = line.text.indexOf(part, after);
  return at === -1 ? trimmed(line) : { from: line.from + at, to: line.from + at + part.length };
}
