import { frontMatterEnd } from "../flavors/front-matter";

/** The inside of one ` ```sql ` fence, in note offsets. */
export interface SqlBlock {
  from: number;
  to: number;
}

const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/**
 * The note's ` ```sql ` blocks, in order. Every fence is followed, so a `sql` fence shown inside
 * another fence stays text, and a fence with no close runs to the end of the note, as CommonMark has it.
 */
export function sqlBlocks(note: string): SqlBlock[] {
  return fencedBlocks(note, "sql");
}

/** The inside of each fence whose info string starts with `language`, in note offsets. */
export function fencedBlocks(note: string, language: string): SqlBlock[] {
  const blocks: SqlBlock[] = [];
  let at = frontMatterEnd(note);
  let fence: { marker: string; size: number; from: number; sql: boolean } | undefined;
  while (at <= note.length) {
    const newline = note.indexOf("\n", at);
    const end = newline === -1 ? note.length : newline;
    const next = end + 1;
    const line = note.slice(at, note[end - 1] === "\r" ? end - 1 : end);
    if (fence) {
      const marker = fence.marker;
      const trimmed = line.trim();
      // The first character settles almost every line, and this runs on all of them.
      const closes = trimmed[0] === marker && /^ {0,3}\S/.test(line) && trimmed.length >= fence.size && [...trimmed].every((character) => character === marker);
      if (closes) {
        if (fence.sql) blocks.push({ from: fence.from, to: at });
        fence = undefined;
      }
    } else {
      const match = opening.exec(line);
      const run = match?.[1];
      const info = (match?.[2] ?? "").trim();
      // A backtick fence's info string cannot hold a backtick, so that line is inline code.
      if (run && !(run.startsWith("`") && info.includes("`"))) {
        fence = { marker: run[0] ?? "`", size: run.length, from: Math.min(next, note.length), sql: info.split(/\s+/)[0]?.toLowerCase() === language };
      }
    }
    if (newline === -1) break;
    at = next;
  }
  if (fence?.sql) blocks.push({ from: fence.from, to: note.length });
  return blocks;
}
