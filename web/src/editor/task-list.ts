import { StateEffect, StateField } from "@codemirror/state";
import { type Command, type EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { TaskList, TaskNote } from "../bridge/protocol";
import { jumpListPanel, type JumpRow } from "./list-panel";
import { fieldSummary, type TaskFields, taskFields, taskMatches, today } from "./task-fields";

// M24.24: every open task across notes, in the list above the editor, under its note's name.

export interface TaskRow extends JumpRow {
  id: string;
  line: number;
  /** The task's words as the note writes them, fields and all, which native finds the line by. */
  source: string;
  /** Its due date, priority and owner (M24.50). */
  fields: TaskFields;
}

/** What the list needs of native, so this module loads with no DOM, as the command tests do. */
export interface TaskSource {
  tasks(): Promise<TaskList>;
  open(id: string, line: number, text: string): void;
}

let source: TaskSource | undefined;

export function connectTasks(tasks: TaskSource): void {
  source = tasks;
}

/**
 * One row per task, in the order native sends them, each under its note's folder and name. A row
 * shows the task's words without its fields, and below them its heading and fields.
 */
export function taskRows(notes: readonly TaskNote[]): TaskRow[] {
  return notes.flatMap((note) =>
    note.tasks.map((task) => {
      const fields = taskFields(task.text);
      const detail = fieldSummary(fields, task.heading);
      return {
        id: note.id,
        line: task.line,
        text: fields.words,
        source: task.text,
        fields,
        group: note.folder === "" ? note.title : `${note.folder}/${note.title}`,
        ...(detail === "" ? {} : { detail }),
      };
    }),
  );
}

/**
 * "12 open tasks in 4 notes", and the singulars, then the older notes native did not read, if any.
 * Nothing for no tasks, so the list says it has none.
 */
export function taskCount(rows: readonly TaskRow[], more: number): string {
  if (rows.length === 0) return "";
  const notes = new Set(rows.map((row) => row.id)).size;
  const count = `${rows.length} open ${rows.length === 1 ? "task" : "tasks"} in ${notes} ${notes === 1 ? "note" : "notes"}`;
  return more === 0 ? count : `${count}, and more in ${more.toLocaleString("en-US")} older ${more === 1 ? "note" : "notes"}`;
}

interface Shown {
  rows: readonly TaskRow[];
  more: number;
}

const showTasks = StateEffect.define<Shown | null>();

const shownTasks = StateField.define<Shown | null>({
  create: () => null,
  update(rows, transaction) {
    for (const effect of transaction.effects) if (effect.is(showTasks)) rows = effect.value;
    return rows;
  },
  provide: (field) => showPanel.from(field, (rows) => (rows ? createList : null)),
});

function closeList(view: EditorView): void {
  view.dispatch({ effects: showTasks.of(null) });
  view.focus();
}

function createList(view: EditorView): Panel {
  return jumpListPanel<TaskRow>(view, {
    placeholder: "Filter open tasks",
    label: "Open tasks",
    rows: (state) => state.field(shownTasks)?.rows ?? [],
    none: "No open tasks",
    noMatch: "No matching tasks",
    note: (state) => taskCount(state.field(shownTasks)?.rows ?? [], state.field(shownTasks)?.more ?? 0),
    stale: (update) => update.startState.field(shownTasks) !== update.state.field(shownTasks),
    jump: (row) => {
      closeList(view);
      source?.open(row.id, row.line, row.source);
    },
    close: () => closeList(view),
    matches: (row, query) => taskMatches(row.fields, query, today()),
  });
}

/** Open Tasks…: asks native for every open task, then lists them with the keys in the filter. */
export const openTasks: Command = (view) => {
  if (!source) return false;
  void source.tasks().then((list) => {
    view.dispatch({ effects: showTasks.of({ rows: taskRows(list.notes), more: list.more }) });
    getPanel(view, createList)?.dom.querySelector("input")?.focus();
  });
  return true;
};

export const taskList = [shownTasks];
