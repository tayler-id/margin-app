import { type Extension, StateEffect, StateField } from "@codemirror/state";
import { type EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import { jumpListPanel } from "./list-panel";
import type { NoteRow } from "./reference";

/** A list of notes above the editor, under a filter. Pin Reference Note… (M24.171) and Merge Note Into… (M24.181) each hold one. */
export interface NotePicker {
  /** The list's state, which the editor's extensions hold. */
  field: Extension;
  /** Shows the rows and puts the keys in the filter. */
  show(view: EditorView, rows: readonly NoteRow[]): void;
}

/** A picker whose filter reads `placeholder` and which hands the note chosen to `chosen`. */
export function notePicker(placeholder: string, chosen: (id: string) => void): NotePicker {
  const show = StateEffect.define<readonly NoteRow[] | null>();
  const field = StateField.define<readonly NoteRow[] | null>({
    create: () => null,
    update(rows, transaction) {
      for (const effect of transaction.effects) if (effect.is(show)) rows = effect.value;
      return rows;
    },
    provide: (state) => showPanel.from(state, (rows) => (rows ? create : null)),
  });

  function close(view: EditorView): void {
    view.dispatch({ effects: show.of(null) });
    view.focus();
  }

  function create(view: EditorView): Panel {
    return jumpListPanel<NoteRow>(view, {
      placeholder,
      label: "Notes",
      rows: (state) => state.field(field) ?? [],
      none: "No other notes",
      noMatch: "No matching notes",
      jump: (row) => {
        close(view);
        chosen(row.id);
      },
      close: () => close(view),
    });
  }

  return {
    field,
    show(view, rows) {
      view.dispatch({ effects: show.of(rows) });
      getPanel(view, create)?.dom.querySelector("input")?.focus();
    },
  };
}
