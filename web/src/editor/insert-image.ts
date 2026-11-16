import type { EditorState, TransactionSpec } from "@codemirror/state";
import { relativeLink } from "./images";

// M24.58: Insert Image…, the way with one click and no drag to put an image in a note. Native saves
// the chosen image into the attachments folder and names its path, and the page puts in its link.

/** The link to `path`, from the notes folder, written relative to the note over the selection, with the caret after it, as a paste writes it. */
export function insertImageLink(state: EditorState, noteId: string, path: string): TransactionSpec {
  const link = `![](${relativeLink(noteId, path)})`;
  const { from, to } = state.selection.main;
  return { changes: { from, to, insert: link }, selection: { anchor: from + link.length }, scrollIntoView: true, userEvent: "input.paste" };
}
