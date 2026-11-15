import { syntaxTree } from "@codemirror/language";
import type { ChangeSpec } from "@codemirror/state";
import type { Command } from "@codemirror/view";

const opening = /^( {0,3})(#{1,6})([ \t]+|$)/;
const closing = /[ \t]+#+[ \t]*$/;

function isHeading(state: Parameters<Command>[0]["state"], pos: number): boolean {
  for (let node: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) {
    if (node.name.startsWith("ATXHeading")) return true;
  }
  return false;
}

/**
 * Backspace at the start of a heading's text (M24.40) makes the heading a paragraph, taking its
 * marks and any closing ones away, as Backspace after a list or quote mark takes that mark. Any
 * other caret, and a selection, leave the key to the commands after it.
 */
export const removeHeadingMark: Command = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const changes: ChangeSpec[] = [];
  for (const range of state.selection.ranges) {
    if (!range.empty) return false;
    const line = state.doc.lineAt(range.head);
    const marks = opening.exec(line.text);
    if (!marks || range.head !== line.from + marks[0].length || !isHeading(state, line.from + (marks[1] ?? "").length)) return false;
    changes.push({ from: line.from, to: range.head });
    const rest = line.text.slice(marks[0].length);
    const close = closing.exec(rest);
    if (close) changes.push({ from: range.head + close.index, to: line.to });
  }
  dispatch(state.update({ changes, scrollIntoView: true, userEvent: "delete.backward" }));
  return true;
};
