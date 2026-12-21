import { syntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { remoteImagesOn } from "./inline-images";
import { marksIn } from "./marks";

/** The pieces of syntax whose marks stand at the two ends of a run of text inside a line. A heading's, a list's and a quote's marks begin a line, belong to none of these, and are no edge to click past. */
const pieces = new Set(["Emphasis", "StrongEmphasis", "Strikethrough", "Highlight", "InlineCode", "Link", "WikiLink"]);

/**
 * Where a click at `pos` lands when the marks of its line are hidden (M24.5). The end of a link's
 * text and the place after its hidden target are drawn at one point, and so are the start of bold
 * text and the place before its marks. The click means the outside one, so what is typed next is
 * no part of the link or the bold. Marks inside marks are all left behind, and the gap between
 * two pieces that touch is between them. Any other place stays.
 */
export function outsideMarks(state: EditorState, pos: number): number {
  const tree = syntaxTree(state);
  const line = state.doc.lineAt(pos);
  const marks = marksIn(tree, state.doc, [{ from: line.from, to: line.to }], state.facet(remoteImagesOn));
  // A mark opens its piece of syntax when the piece starts with it, and closes it when the piece ends with it.
  const side = (mark: { from: number; to: number }): "open" | "close" | undefined => {
    let node: SyntaxNode | null = tree.resolveInner(mark.from, 1);
    while (node && !pieces.has(node.name)) node = node.parent;
    return !node ? undefined : mark.from === node.from ? "open" : mark.to === node.to ? "close" : undefined;
  };
  let at = pos;
  for (let mark = marks.find((one) => one.from === at && side(one) === "close"); mark; mark = marks.find((one) => one.from === at && side(one) === "close")) at = mark.to;
  for (let mark = marks.find((one) => one.to === at && side(one) === "open"); mark; mark = marks.find((one) => one.to === at && side(one) === "open")) at = mark.from;
  return at;
}

/**
 * A click on a line whose marks are hidden is put outside the marks it stands beside. On a line
 * the selection was already on, the marks show, and a click there means the place it is on. A
 * drag and a double-click select something, and are left as they are.
 */
export const edgeClicks = EditorState.transactionFilter.of((transaction) => {
  if (!transaction.selection || transaction.docChanged || !transaction.isUserEvent("select.pointer")) return transaction;
  const { main, ranges } = transaction.selection;
  if (ranges.length !== 1 || !main.empty) return transaction;
  const before = transaction.startState;
  const line = before.doc.lineAt(main.head);
  if (before.selection.ranges.some((range) => range.from <= line.to && range.to >= line.from)) return transaction;
  const out = outsideMarks(before, main.head);
  return out === main.head ? transaction : [transaction, { selection: EditorSelection.cursor(out), sequential: true }];
});
