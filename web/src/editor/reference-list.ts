import { StateEffect, StateField } from "@codemirror/state";
import { type Command, type EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import { jumpListPanel } from "./list-panel";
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

const showPicker = StateEffect.define<readonly NoteRow[] | null>();

const pickerRows = StateField.define<readonly NoteRow[] | null>({
  create: () => null,
  update(rows, transaction) {
    for (const effect of transaction.effects) if (effect.is(showPicker)) rows = effect.value;
    return rows;
  },
  provide: (field) => showPanel.from(field, (rows) => (rows ? createPicker : null)),
});

function closePicker(view: EditorView): void {
  view.dispatch({ effects: showPicker.of(null) });
  view.focus();
}

/** The folder's other notes above the editor, under a filter. The one chosen is pinned. */
function createPicker(view: EditorView): Panel {
  return jumpListPanel<NoteRow>(view, {
    placeholder: "Pin a note as reference",
    label: "Notes",
    rows: (state) => state.field(pickerRows) ?? [],
    none: "No other notes",
    noMatch: "No matching notes",
    jump: (row) => {
      closePicker(view);
      pane?.pin(row.id);
    },
    close: () => closePicker(view),
  });
}

/** Pin Reference Note…: lists the notes to pin, with the keys in the list's filter. */
export const pinReference: Command = (view) => {
  if (!pane) return false;
  void pane.rows().then((rows) => {
    view.dispatch({ effects: showPicker.of(rows) });
    getPanel(view, createPicker)?.dom.querySelector("input")?.focus();
  });
  return true;
};

export const unpinReference: Command = () => {
  pane?.unpin();
  return pane !== undefined;
};

/** The list's state, which the editor's extensions hold. */
export const referencePicker = [pickerRows];
