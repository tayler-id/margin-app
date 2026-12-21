import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { ChangeSpec, EditorState } from "@codemirror/state";
import type { Command } from "@codemirror/view";

/** The columns one ⇧Tab takes from a line, which is the width a tab is drawn at. */
const level = 4;

/** The first and last line the selection works on, or null when it holds no line break. A last line it only reaches the start of is left out. */
function span(state: EditorState): { first: number; last: number } | null {
  const { from, to } = state.selection.main;
  const first = state.doc.lineAt(from).number;
  const end = state.doc.lineAt(to);
  if (end.number === first) return null;
  return { first, last: end.from === to ? end.number - 1 : end.number };
}

/** Whether the selection holds a line break, so Tab and ⇧Tab work on its lines (the Tab table's `selectedLines` row). */
export const spansLines = (state: EditorState): boolean => span(state) !== null;

/**
 * Each of the lines that has text, with the place the text starts: the line's start, or after a
 * quote's marks and the one space that goes with the last. A `>` in a fenced block is no mark.
 */
function texts(state: EditorState, lines: { first: number; last: number }): { at: number; text: string }[] {
  const from = state.doc.line(lines.first).from;
  const to = state.doc.line(lines.last).to;
  const marks = new Map<number, number>();
  (ensureSyntaxTree(state, to, 200) ?? syntaxTree(state)).iterate({
    from,
    to,
    enter: (node) => {
      if (node.name === "QuoteMark") marks.set(state.doc.lineAt(node.from).number, node.to);
    },
  });
  const found: { at: number; text: string }[] = [];
  for (let n = lines.first; n <= lines.last; n += 1) {
    const line = state.doc.line(n);
    const mark = marks.get(n);
    let at = line.from;
    if (mark !== undefined) at = line.text[mark - line.from] === " " ? mark + 1 : mark;
    const text = line.text.slice(at - line.from);
    if (text.trim() !== "") found.push({ at, text });
  }
  return found;
}

/** How many characters at the start of `text` make one level: a tab, or up to four spaces, or fewer spaces and the tab after them. */
function oneLevel(text: string): number {
  let spaces = 0;
  while (spaces < level && text[spaces] === " ") spaces += 1;
  return spaces < level && text[spaces] === "\t" ? spaces + 1 : spaces;
}

/**
 * Tab over a selection that holds a line break (M24.7). Each line gets one tab, the character Tab
 * types at a caret, and the selection stays on the text it held, as it does when a list's items nest.
 * The view is not scrolled to the selection's head, which after ⌘A is the note's end.
 */
export const indentLines: Command = ({ state, dispatch }) => {
  const lines = span(state);
  if (!lines) return false;
  const changes: ChangeSpec[] = texts(state, lines).map(({ at }) => ({ from: at, insert: "\t" }));
  if (changes.length > 0) dispatch(state.update({ changes, userEvent: "indent" }));
  return true;
};

/** ⇧Tab over such a selection takes one level from each line that has one. History would join two quick deletes, so each press is kept apart. */
export const outdentLines: Command = ({ state, dispatch }) => {
  const lines = span(state);
  if (!lines) return false;
  const changes: ChangeSpec[] = [];
  for (const { at, text } of texts(state, lines)) {
    const cut = oneLevel(text);
    if (cut > 0) changes.push({ from: at, to: at + cut });
  }
  if (changes.length > 0) dispatch(state.update({ changes, userEvent: "delete.dedent", annotations: isolateHistory.of("full") }));
  return true;
};
