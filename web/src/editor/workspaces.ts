import { StateEffect, StateField } from "@codemirror/state";
import { type Command, type EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { WorkspaceEntry } from "../bridge/protocol";
import { jumpListPanel, type JumpRow } from "./list-panel";

// M34.3: Switch Workspace… lists the notes folders Margin remembers, the open one checked, and
// Enter asks native to switch, which saves the open note and opens the note last open there.

interface WorkspaceRow extends JumpRow {
  path: string;
}

/** A workspace's row: its name, a check on the open one, and its path, after Missing when it is gone. */
export function workspaceRow(entry: WorkspaceEntry): WorkspaceRow {
  return {
    path: entry.path,
    text: entry.name,
    ...(entry.current ? { lead: "✓" } : {}),
    detail: entry.missing ? `Missing · ${entry.place}` : entry.place,
  };
}

/** What the command asks of native and of the page, so this module loads with no DOM. */
export interface WorkspaceHost {
  list(): Promise<WorkspaceEntry[]>;
  /** Answers with why the switch did not happen, or null when it did. */
  switchTo(path: string): Promise<string | null>;
  notice(text: string): void;
}

let host: WorkspaceHost | undefined;

export function connectWorkspaces(next: WorkspaceHost): void {
  host = next;
}

const showWorkspaces = StateEffect.define<readonly WorkspaceRow[] | null>();

const shownWorkspaces = StateField.define<readonly WorkspaceRow[] | null>({
  create: () => null,
  update(rows, transaction) {
    for (const effect of transaction.effects) if (effect.is(showWorkspaces)) rows = effect.value;
    return rows;
  },
  provide: (field) => showPanel.from(field, (rows) => (rows ? createWorkspaces : null)),
});

function close(view: EditorView): void {
  view.dispatch({ effects: showWorkspaces.of(null) });
  view.focus();
}

async function switchTo(view: EditorView, current: WorkspaceHost, row: WorkspaceRow): Promise<void> {
  close(view);
  const problem = await current.switchTo(row.path);
  if (problem !== null) current.notice(problem);
}

function createWorkspaces(view: EditorView): Panel {
  return jumpListPanel<WorkspaceRow>(view, {
    placeholder: "Filter workspaces",
    label: "Workspaces",
    rows: (state) => state.field(shownWorkspaces) ?? [],
    none: "No workspaces",
    noMatch: "No matching workspaces",
    stale: (update) => update.startState.field(shownWorkspaces) !== update.state.field(shownWorkspaces),
    jump: (row) => {
      if (host) void switchTo(view, host, row);
    },
    close: () => close(view),
    // The list runs newest first, so the open workspace leads and Enter goes back to the one before it.
    choose: (rows) => {
      const other = rows.findIndex((row) => row.lead === undefined);
      return other === -1 ? undefined : other;
    },
  });
}

/** Switch Workspace…: the workspaces, newest first. Enter switches to the chosen one. */
export const workspaceList: Command = (view) => {
  const current = host;
  if (current === undefined) return false;
  void current.list().then((entries) => {
    if (entries.length < 2) {
      current.notice("Margin knows one workspace. Add Workspace… adds another folder.");
      return;
    }
    view.dispatch({ effects: showWorkspaces.of(entries.map(workspaceRow)) });
    getPanel(view, createWorkspaces)?.dom.querySelector("input")?.focus();
  });
  return true;
};

export const workspacePanels = [shownWorkspaces];
