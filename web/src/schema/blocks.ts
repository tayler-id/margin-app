import { frontMatterEnd } from "../flavors/front-matter";

/** The inside of one ` ```sql ` fence, in note offsets. */
export interface SqlBlock {
  from: number;
  to: number;
}

const fenceRun = /^(`{3,}|~{3,})(.*)$/;
const listItem = /^(\s*)((?:[-*+]|\d{1,9}[.)])[ \t]+)/;
const quoteMark = /^ {0,3}> ?/;

interface Scan {
  /** Each fence's inside with its language, in note offsets. */
  fences: { from: number; to: number; language: string; words: string[] }[];
  /** The quote marks on the lines inside a quoted fence, which `readable` turns to spaces. */
  marks: { from: number; to: number }[];
}

let last: { note: string; scan: Scan } | undefined;

/**
 * Every fence of the note, as CommonMark reads one in the places notes put them: at the top, on a
 * list item's line or under a nested list, and in a quote, where the quote's end ends the fence
 * too (M20-P2-2, M21-P3-2). A fence indented four spaces with no list above it is code. A backtick
 * fence's info string cannot hold a backtick, so that line is inline code.
 */
function scan(note: string): Scan {
  if (last?.note === note) return last.scan;
  const fences: Scan["fences"] = [];
  const marks: Scan["marks"] = [];
  let at = frontMatterEnd(note);
  let fence: { marker: string; size: number; from: number; language: string; words: string[]; indent: number; quoted: boolean } | undefined;
  let listContent: number | undefined;
  while (at <= note.length) {
    const newline = note.indexOf("\n", at);
    const end = newline === -1 ? note.length : newline;
    const next = end + 1;
    const line = note.slice(at, note[end - 1] === "\r" ? end - 1 : end);
    const quote = quoteMark.exec(line)?.[0] ?? "";
    const body = line.slice(quote.length);
    if (fence?.quoted && quote === "") {
      fences.push({ from: fence.from, to: at, language: fence.language, words: fence.words });
      fence = undefined;
    }
    if (fence) {
      if (fence.quoted) marks.push({ from: at, to: at + quote.length });
      const trimmed = body.trim();
      const leading = body.length - body.trimStart().length;
      // The first character settles almost every line, and this runs on all of them.
      const closes = trimmed[0] === fence.marker && leading <= fence.indent + 3 && trimmed.length >= fence.size && [...trimmed].every((character) => character === fence?.marker);
      if (closes) {
        fences.push({ from: fence.from, to: at, language: fence.language, words: fence.words });
        fence = undefined;
      }
    } else {
      const item = listItem.exec(body);
      const spaces = body.length - body.trimStart().length;
      const prefix = item ? (item[0].length) : spaces;
      const rest = body.slice(prefix);
      const match = fenceRun.exec(rest);
      const run = match?.[1];
      const info = (match?.[2] ?? "").trim();
      const placed = spaces <= 3 || (listContent !== undefined && spaces >= listContent && spaces - listContent <= 3);
      if (run && placed && !(run.startsWith("`") && info.includes("`"))) {
        const words = info === "" ? [] : info.toLowerCase().split(/\s+/);
        fence = { marker: run[0] ?? "`", size: run.length, from: Math.min(next, note.length), language: words[0] ?? "", words, indent: prefix, quoted: quote !== "" };
      }
      if (item) listContent = (item[1]?.length ?? 0) + (item[2]?.length ?? 0);
      else if (body.trim() !== "" && spaces < (listContent ?? 0)) listContent = undefined;
    }
    if (newline === -1) break;
    at = next;
  }
  if (fence) fences.push({ from: fence.from, to: note.length, language: fence.language, words: fence.words });
  const found = { fences, marks };
  last = { note, scan: found };
  return found;
}

/** The note's ` ```sql ` blocks, in order. A fence with no close runs to the end of the note, as CommonMark has it. */
export function sqlBlocks(note: string): SqlBlock[] {
  return fencedBlocks(note, "sql");
}

/** Every fence's inside with the words of its info string, lowercased, in note offsets (M35.3). */
export function allFences(note: string): { from: number; to: number; words: string[] }[] {
  return scan(note).fences.map(({ from, to, words }) => ({ from, to, words }));
}

/** The inside of each fence whose info string starts with `language`, in note offsets. */
export function fencedBlocks(note: string, language: string): SqlBlock[] {
  return scan(note).fences.filter((fence) => fence.language === language).map(({ from, to }) => ({ from, to }));
}

/** The note with the quote marks inside a quoted fence turned to spaces, so a block's offsets read its code alone. */
export function readable(note: string): string {
  const { marks } = scan(note);
  if (marks.length === 0) return note;
  let text = "";
  let at = 0;
  for (const { from, to } of marks) {
    text += note.slice(at, from) + " ".repeat(to - from);
    at = to;
  }
  return text + note.slice(at);
}
