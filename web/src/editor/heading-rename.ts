import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { HeadingEdit } from "../bridge/protocol";

/** How a rename reaches native: the note's text and where the heading's text sits in it. */
export type HeadingRenamer = (text: string, from: number, to: number) => Promise<readonly HeadingEdit[]>;

let renamer: HeadingRenamer | undefined;

export function connectHeadingRename(next: HeadingRenamer): void {
  renamer = next;
}

const heading = /^(ATX|Setext)Heading[1-6]$/;
const blank = (char: string) => char === " " || char === "\t";

/**
 * Where the text of the heading on the caret's line sits: after an ATX heading's opening marks and
 * before its closing ones, or above a Setext heading's underline, without the spaces around it.
 * Null off a heading, or on one with no text.
 */
export function headingTextAt(state: EditorState): { from: number; to: number } | null {
  const line = state.doc.lineAt(state.selection.main.head);
  let found: { from: number; to: number } | null = null;
  syntaxTree(state).iterate({
    from: line.from,
    to: line.to,
    enter: (node) => {
      if (found !== null) return false;
      const kind = heading.exec(node.name)?.[1];
      if (kind === undefined) return true;
      const marks = node.node.getChildren("HeaderMark");
      let from = node.from;
      let to = node.to;
      if (kind === "ATX") {
        const [open] = marks;
        const close = marks.length > 1 ? marks.at(-1) : undefined;
        if (open) from = open.to;
        if (close) to = close.from;
      } else {
        const underline = marks.at(-1);
        if (underline) to = state.doc.lineAt(underline.from).from - 1;
      }
      while (from < to && blank(state.sliceDoc(from, from + 1))) from += 1;
      while (to > from && blank(state.sliceDoc(to - 1, to))) to -= 1;
      if (from < to) found = { from, to };
      return false;
    },
  });
  return found;
}

/**
 * Rename heading… (M16.8): native asks for the new name, counts the links to the old one, and
 * answers the open note's edits, which land as one step ⌘Z takes back.
 */
export function renameHeading(view: EditorView): boolean {
  const at = headingTextAt(view.state);
  if (at === null || renamer === undefined) return false;
  const text = view.state.doc.toString();
  void renamer(text, at.from, at.to)
    .catch((): readonly HeadingEdit[] => [])
    .then((edits) => {
      // The sheet is modal, but a reload of an outside edit can still change the note under it.
      if (edits.length === 0 || view.state.doc.toString() !== text) return;
      view.dispatch({ changes: edits.map(({ from, to, insert }) => ({ from, to, insert })), userEvent: "input.rename" });
    });
  return true;
}
