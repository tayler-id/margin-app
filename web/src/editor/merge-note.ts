import type { Command } from "@codemirror/view";
import { notePicker } from "./note-picker";
import type { NoteRow } from "./reference";

/** What Merge Note Into… needs of the page: the folder's other notes, and native to merge into one (M24.181). */
export interface MergeHost {
  rows(): Promise<NoteRow[]>;
  merge(into: string): void;
}

let host: MergeHost | undefined;

export function connectMerge(next: MergeHost): void {
  host = next;
}

const picker = notePicker("Merge this note into", (id) => host?.merge(id));

/**
 * Merge Note Into…: lists the folder's other notes under a filter. Native saves the open note,
 * asks, merges it into the one chosen and opens that one. A read-only note offers no list.
 */
export const mergeNote: Command = (view) => {
  if (view.state.readOnly || host === undefined) return false;
  void host.rows().then((rows) => picker.show(view, rows));
  return true;
};

/** The list's state, which the editor's extensions hold. */
export const mergePicker = [picker.field];
