import type { Command } from "@codemirror/view";
import { notePicker } from "./note-picker";
import type { NoteRow } from "./reference";

// M24.171: the list of notes to pin as a reference, and the two commands.

/** What the list and its commands need of the pane, so this module loads with no DOM, as the command tests do. */
export interface ReferenceTarget {
  rows(): Promise<NoteRow[]>;
  pin(id: string): void;
  unpin(): void;
}

let pane: ReferenceTarget | undefined;

export function connectReference(reference: ReferenceTarget): void {
  pane = reference;
}

/** The folder's other notes above the editor, under a filter. The one chosen is pinned. */
const picker = notePicker("Pin a note as reference", (id) => pane?.pin(id));

/** Pin Reference Note…: lists the notes to pin, with the keys in the list's filter. */
export const pinReference: Command = (view) => {
  if (!pane) return false;
  void pane.rows().then((rows) => picker.show(view, rows));
  return true;
};

export const unpinReference: Command = () => {
  pane?.unpin();
  return pane !== undefined;
};

/** The list's state, which the editor's extensions hold. */
export const referencePicker = [picker.field];
