import { frontMatterEnd } from "../flavors/front-matter";

/** Where a reply lands when it does not rewrite what the run read, and how it sits there. */
export interface Landing {
  from: number;
  to: number;
  frame: (reply: string) => string;
}

/**
 * New text goes below the line that ends what it came from, with a blank line each side. A caret in
 * the front matter, which is where a note with front matter opens, counts as the front matter's
 * end, so the text lands under it and not in it.
 */
export function below(doc: string, at: number): Landing {
  const last = doc.slice(0, Math.max(at, frontMatterEnd(doc))).trimEnd().length;
  const newline = doc.indexOf("\n", last);
  const end = newline < 0 ? doc.length : newline;
  const next = doc.slice(end + 1).split("\n", 1)[0] ?? "";
  const gap = next.trim() === "" ? "" : "\n";
  return { from: end, to: end, frame: (reply) => `\n\n${reply}${gap}` };
}

/** The first line of a reply, without the heading mark, emphasis, quotes or full stop a model puts around a title. */
export function titleLine(reply: string): string {
  const line = reply.split("\n").find((candidate) => candidate.trim() !== "") ?? "";
  return line
    .trim()
    .replace(/^#+\s*/, "")
    .replace(/^["'“‘*_]+/, "")
    .replace(/["'”’*_.]+$/, "");
}

/** A title replaces the note's first heading when the note opens with one, and otherwise goes on top, below any front matter. */
export function titleLanding(doc: string): Landing {
  const end = frontMatterEnd(doc);
  const start = end + (/^\s*/.exec(doc.slice(end))?.[0].length ?? 0);
  const current = /^# .*/.exec(doc.slice(start))?.[0];
  if (current !== undefined) return { from: start, to: start + current.length, frame: (reply) => `# ${titleLine(reply)}` };
  return { from: start, to: start, frame: (reply) => `# ${titleLine(reply)}\n\n` };
}

/** The text up to the end of its `count`th word. */
export function firstWords(text: string, count: number): string {
  let seen = 0;
  for (const { index, 0: word } of text.matchAll(/\S+/g)) {
    seen += 1;
    if (seen === count) return text.slice(0, index + word.length);
  }
  return text;
}
