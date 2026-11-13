import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { Command } from "@codemirror/view";

export interface FormatChange {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}

/** What is left exactly as written: in these a space at a line's end or a run of blank lines can mean something, or is the author's own. */
export const asWritten = new Set(["FencedCode", "CodeBlock", "BlockMath", "HTMLBlock", "CommentBlock", "FrontMatter"]);

/**
 * The changes Format document makes (M24.6), each the least that does it, in order. It takes away
 * what means nothing: spaces and tabs at the end of a line, apart from the two of a hard break,
 * more than one blank line in a row, blank lines at the start, and all but one newline at the
 * end. It adds only that last newline. Tables, list marks and numbers are the author's choice.
 */
export function formatChanges(state: EditorState): FormatChange[] {
  const { doc } = state;
  const tree = ensureSyntaxTree(state, doc.length, 1000) ?? syntaxTree(state);
  const kept: { from: number; to: number }[] = [];
  const breaks = new Set<number>();
  tree.iterate({
    enter: (node) => {
      if (node.name === "HardBreak") breaks.add(doc.lineAt(node.from).number);
      if (!asWritten.has(node.name)) return true;
      kept.push({ from: node.from, to: node.to });
      return false;
    },
  });
  const written = (line: { from: number; to: number }): boolean => kept.some((one) => one.from <= line.to && line.from <= one.to);
  // A blank line of a block left as written is never met here: the loop passes such a block's lines, and none begins with a blank line.
  const blank = (number: number): boolean => /^[ \t]*$/.test(doc.line(number).text);
  const changes: FormatChange[] = [];
  const cut = (from: number, to: number, insert = ""): void => {
    if (from < to || insert !== "") changes.push({ from, to, insert });
  };
  for (let number = 1; number <= doc.lines; number += 1) {
    const line = doc.line(number);
    if (written(line)) continue;
    if (!blank(number)) {
      const spaces = /[ \t]+$/.exec(line.text)?.[0] ?? "";
      // A hard break is two spaces or more before a line that goes on, and two say it. One written with a backslash has no spaces to keep.
      const keep = breaks.has(number) && spaces !== "" ? "  " : "";
      if (spaces !== keep) cut(line.to - spaces.length, line.to, keep);
      continue;
    }
    let last = number;
    while (last < doc.lines && blank(last + 1)) last += 1;
    const end = doc.line(last);
    // A note of nothing but blank lines has nothing to format.
    if (number === 1 && last === doc.lines) break;
    // Before the first line they all go. At the end the last one stays, which is the note's final newline. Between blocks one stays.
    if (number === 1) cut(0, doc.line(last + 1).from);
    else cut(line.from, end.to);
    number = last;
  }
  const final = doc.line(doc.lines);
  if (doc.length > 0 && !/^[ \t]*$/.test(final.text)) cut(doc.length, doc.length, "\n");
  return changes;
}

/** Format document: every change at once, so one undo takes it back. Nothing else runs it, and a save never does. */
export const formatDocument: Command = (view) => {
  if (view.state.readOnly) return false;
  const changes = formatChanges(view.state);
  if (changes.length > 0) view.dispatch({ changes, userEvent: "input.format" });
  return true;
};
