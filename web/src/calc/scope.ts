import { frontMatterEnd } from "../flavors/front-matter";

/** Lines a calculation reads, 0-based, from the first through the line before `to`. */
export interface Scope {
  readonly from: number;
  readonly to: number;
  readonly kind: "fence" | "note";
}

const fenceOpen = /^ {0,3}(`{3,}|~{3,})[ \t]*([^\s`]*)/;
const tableDelimiter = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const htmlStart = /^ {0,3}<(?:[A-Za-z][A-Za-z0-9-]*[\s/>]|[A-Za-z][A-Za-z0-9-]*$|\/[A-Za-z]|!--)/;
const blank = (line: string | undefined) => line === undefined || line.trim() === "";

/** The line after the closing fence, or the end of the note when the fence never closes. */
function fenceEnd(lines: readonly string[], open: number, marks: string): number {
  const closing = new RegExp(`^ {0,3}${marks[0] === "`" ? "`" : "~"}{${marks.length},}[ \\t]*$`);
  for (let at = open + 1; at < lines.length; at += 1) if (closing.test(lines[at] as string)) return at;
  return lines.length;
}

/**
 * Where a note's calculations run: each ` ```calc ` fence, and with `calc: true` the whole note after
 * its front matter, apart from other fences, tables and HTML blocks.
 */
export function scopesOf(text: string, frontMatterCalc: boolean): Scope[] {
  const lines = text.split(/\r?\n/);
  const front = text.slice(0, frontMatterEnd(text));
  const first = front === "" ? 0 : front.split("\n").length - (front.endsWith("\n") ? 1 : 0);
  const out: Scope[] = [];
  let noteFrom: number | null = frontMatterCalc ? first : null;
  const leaveNote = (at: number) => {
    if (noteFrom !== null && noteFrom < at) out.push({ from: noteFrom, to: at, kind: "note" });
  };
  let at = first;
  while (at < lines.length) {
    const line = lines[at] as string;
    const fence = fenceOpen.exec(line);
    if (fence) {
      leaveNote(at);
      const end = fenceEnd(lines, at, fence[1] as string);
      if ((fence[2] as string).toLowerCase() === "calc" && end > at + 1) out.push({ from: at + 1, to: end, kind: "fence" });
      at = end + 1;
      if (frontMatterCalc) noteFrom = at;
      continue;
    }
    if (frontMatterCalc) {
      let end: number | null = null;
      if (line.includes("|") && tableDelimiter.test(lines[at + 1] ?? "") && (lines[at + 1] as string).includes("-")) {
        end = at + 2;
        while (!blank(lines[end]) && (lines[end] as string).includes("|")) end += 1;
      } else if (htmlStart.test(line)) {
        end = at;
        if (line.trimStart().startsWith("<!--")) {
          while (end < lines.length && !(lines[end] as string).includes("-->")) end += 1;
          end += 1;
        } else {
          while (!blank(lines[end])) end += 1;
        }
      }
      if (end !== null) {
        leaveNote(at);
        at = Math.min(end, lines.length);
        noteFrom = at;
        continue;
      }
    }
    at += 1;
  }
  leaveNote(lines.length);
  return out;
}
