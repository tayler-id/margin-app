import { StateEffect, StateField } from "@codemirror/state";
import { type Command, type EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { BackupItem, BackupNote, BackupNotes, BackupRestored } from "../bridge/protocol";
import { jumpListPanel, type JumpRow } from "./list-panel";
import { snapshotLabel } from "./restore-section";

// M24.271: Browse Backups… lists the backups, then the chosen one's notes, and Enter puts a note back.

/** What the lists need of native and of the page, so this module loads with no DOM, as the command tests do. */
export interface BackupSource {
  list(): Promise<BackupItem[]>;
  notes(name: string): Promise<BackupNotes>;
  restore(name: string, path: string): Promise<BackupRestored>;
  show(name: string): void;
  notice(text: string): void;
}

let source: BackupSource | undefined;

export function connectBackups(backups: BackupSource): void {
  source = backups;
}

export interface BackupRow extends JumpRow {
  name: string;
}

export interface BackupNoteRow extends JumpRow {
  path: string;
}

/** One row per backup, newest first: its day and time, and how many files it holds. */
export function backupRows(items: readonly BackupItem[], now: Date): BackupRow[] {
  return items.map((item) => ({ name: item.name, text: snapshotLabel(new Date(item.at), now), detail: item.files === 1 ? "1 file" : `${item.files.toLocaleString("en-US")} files` }));
}

const stateWords = { same: "Same as now", changed: "Changed since", gone: "No longer in the folder" } as const;

/** One row per note, by its path, with what it is in the notes folder now. */
export function noteRows(notes: readonly BackupNote[]): BackupNoteRow[] {
  return notes.map((note) => ({ path: note.path, text: note.path.replace(/\.[^./]+$/, ""), detail: stateWords[note.state] }));
}

const showBackups = StateEffect.define<readonly BackupRow[] | null>();
const showNotes = StateEffect.define<{ backup: BackupRow; rows: readonly BackupNoteRow[] } | null>();

const shownBackups = StateField.define<readonly BackupRow[] | null>({
  create: () => null,
  update(rows, transaction) {
    for (const effect of transaction.effects) if (effect.is(showBackups)) rows = effect.value;
    return rows;
  },
  provide: (field) => showPanel.from(field, (rows) => (rows ? createBackups : null)),
});

const shownNotes = StateField.define<{ backup: BackupRow; rows: readonly BackupNoteRow[] } | null>({
  create: () => null,
  update(shown, transaction) {
    for (const effect of transaction.effects) if (effect.is(showNotes)) shown = effect.value;
    return shown;
  },
  provide: (field) => showPanel.from(field, (shown) => (shown ? createNotes : null)),
});

function closeAll(view: EditorView): void {
  view.dispatch({ effects: [showBackups.of(null), showNotes.of(null)] });
  view.focus();
}

function focusList(view: EditorView, panel: (view: EditorView) => Panel): void {
  getPanel(view, panel)?.dom.querySelector("input")?.focus();
}

async function openBackup(view: EditorView, backup: BackupRow): Promise<void> {
  if (!source) return;
  const notes = await source.notes(backup.name);
  if ("problem" in notes) return source.notice(notes.problem);
  view.dispatch({ effects: [showBackups.of(null), showNotes.of({ backup, rows: noteRows(notes.notes) })] });
  focusList(view, createNotes);
}

function createBackups(view: EditorView): Panel {
  return jumpListPanel<BackupRow>(view, {
    placeholder: "Filter backups",
    label: "Backups",
    rows: (state) => state.field(shownBackups) ?? [],
    none: "No backups yet",
    noMatch: "No matching backups",
    stale: (update) => update.startState.field(shownBackups) !== update.state.field(shownBackups),
    jump: (row) => void openBackup(view, row),
    close: () => closeAll(view),
    actions: [
      {
        label: "Show in Finder",
        keys: "⌥↩",
        pressed: (event) => event.key === "Enter" && event.altKey,
        offered: () => true,
        run: (row) => source?.show(row.name),
      },
    ],
  });
}

function createNotes(view: EditorView): Panel {
  return jumpListPanel<BackupNoteRow>(view, {
    placeholder: "Filter the backup's notes",
    label: "Notes in the backup",
    rows: (state) => state.field(shownNotes)?.rows ?? [],
    none: "This backup holds no notes",
    noMatch: "No matching notes",
    note: (state) => {
      const shown = state.field(shownNotes);
      return shown ? `From ${shown.backup.text}. Enter puts a note back without overwriting.` : "";
    },
    stale: (update) => update.startState.field(shownNotes) !== update.state.field(shownNotes),
    jump: (row) => {
      const shown = view.state.field(shownNotes);
      closeAll(view);
      if (!shown || !source) return;
      const notice = source.notice;
      void source.restore(shown.backup.name, row.path).then(
        (reply) => notice(reply.said),
        () => notice("Margin could not restore that note."),
      );
    },
    close: () => closeAll(view),
  });
}

/** Browse Backups…: lists the notes folder's backups, newest first. */
export const browseBackups: Command = (view) => {
  if (!source) return false;
  const now = new Date();
  void source.list().then((items) => {
    view.dispatch({ effects: [showNotes.of(null), showBackups.of(backupRows(items, now))] });
    focusList(view, createBackups);
  });
  return true;
};

export const backupLists = [shownBackups, shownNotes];
