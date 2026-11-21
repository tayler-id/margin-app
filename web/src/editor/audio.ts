import type { EditorState, TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { below } from "../ai/landing";
import { endProposal, growProposal, openProposal } from "../ai/proposal";
import { takeRun } from "../ai/run";
import { relativeLink } from "./images";

// M41.8: Transcribe Audio…. Native copies the recording into the attachments folder, the page links
// it on a line of its own, and its transcript lands below that line as a proposal.

const recording = (noteId: string, path: string) => `![Recording](${relativeLink(noteId, path)})`;

/** The recording's link on the caret's line when that line is empty, or else on a new paragraph after it. */
export function insertAudioLink(state: EditorState, noteId: string, path: string): TransactionSpec {
  const link = recording(noteId, path);
  const line = state.doc.lineAt(state.selection.main.head);
  const empty = line.text.trim() === "";
  const insert = empty ? link : `\n\n${link}`;
  const from = empty ? line.from : line.to;
  return { changes: { from, to: line.to, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true, userEvent: "input" };
}

/** Where the first line that links the recording ends, or null when the note no longer links it. */
export function linkEnd(doc: string, noteId: string, path: string): number | null {
  const at = doc.indexOf(`](${relativeLink(noteId, path)})`);
  if (at < 0) return null;
  const end = doc.indexOf("\n", at);
  return end < 0 ? doc.length : end;
}

/**
 * The transcript lands below the recording's link as a proposal, so the note changes only on
 * Accept. The words are the recording's own, so none is flagged. Gives why it did not land.
 */
export function landTranscript(view: EditorView, noteId: string, path: string, markdown: string): string | null {
  if (view.state.readOnly) return "This note is read-only, so its transcript did not land.";
  const doc = view.state.doc.toString();
  const at = linkEnd(doc, noteId, path);
  if (at === null) return "The recording's link is gone from the note, so its transcript did not land.";
  const run = takeRun();
  view.dispatch({ effects: [openProposal.of({ run, ...below(doc, at), flagsOf: () => [] }), growProposal.of({ run, text: markdown }), endProposal.of({ run, finish: { kind: "done" } })] });
  return null;
}
