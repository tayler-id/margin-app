import { StateEffect, StateField } from "@codemirror/state";
import { type Command, type EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import { checkAgentFile } from "./agent-files";
import { jumpListPanel, type JumpRow } from "./list-panel";

// M24.57: Check Agent Files lists the notes folder's agent instruction files and what their docs say is wrong.

export type AgentFiles = { files: { path: string; text: string }[]; tooBig: string[] };

export interface AgentRow extends JumpRow {
  path: string;
}

/**
 * One row per problem in its file's group, which the list heads with the file's path, or one row
 * that says a file has none, each with the file's kind and where it applies below, and one for
 * each file too big to read.
 */
export function agentRows(found: AgentFiles): AgentRow[] {
  const rows: AgentRow[] = [];
  for (const file of found.files) {
    const check = checkAgentFile(file.path, file.text);
    const base = { path: file.path, group: file.path, detail: check.applies ? `${check.label} · ${check.applies}` : check.label };
    if (check.problems.length === 0) rows.push({ ...base, text: "No problems" });
    else for (const problem of check.problems) rows.push({ ...base, text: problem });
  }
  for (const path of found.tooBig) rows.push({ path, group: path, text: "Over 1 MB, so Margin did not read it", detail: checkAgentFile(path, "").label });
  return rows;
}

const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** The list's note: how many files and how many problems. */
export function agentNote(found: AgentFiles): string {
  const problems = found.files.reduce((sum, file) => sum + checkAgentFile(file.path, file.text).problems.length, 0);
  return `${count(found.files.length + found.tooBig.length, "file", "files")}, ${problems === 0 ? "no problems" : count(problems, "problem", "problems")}`;
}

/** What the command asks of native and the page. */
export interface AgentHost {
  files(): Promise<AgentFiles>;
  show(path: string): void;
  notice(text: string): void;
}

let host: AgentHost | undefined;

export function connectAgentFiles(next: AgentHost): void {
  host = next;
}

interface Shown {
  rows: readonly AgentRow[];
  note: string;
}

const showAgents = StateEffect.define<Shown | null>();

const shownAgents = StateField.define<Shown | null>({
  create: () => null,
  update(shown, transaction) {
    for (const effect of transaction.effects) if (effect.is(showAgents)) shown = effect.value;
    return shown;
  },
  provide: (field) => showPanel.from(field, (shown) => (shown ? createAgents : null)),
});

function close(view: EditorView): void {
  view.dispatch({ effects: showAgents.of(null) });
  view.focus();
}

function createAgents(view: EditorView): Panel {
  return jumpListPanel<AgentRow>(view, {
    placeholder: "Filter agent files",
    label: "Agent files",
    rows: (state) => state.field(shownAgents)?.rows ?? [],
    none: "No agent files",
    noMatch: "No matching problems",
    note: (state) => state.field(shownAgents)?.note ?? "",
    stale: (update) => update.startState.field(shownAgents) !== update.state.field(shownAgents),
    jump: (row) => {
      close(view);
      host?.show(row.path);
    },
    close: () => close(view),
  });
}

/** Check Agent Files: the notes folder's agent instruction files, hidden ones among them, checked against their agents' docs. */
export const checkAgentFiles: Command = (view) => {
  const current = host;
  if (current === undefined) return false;
  void current.files().then(
    (found) => {
      if (found.files.length === 0 && found.tooBig.length === 0) return current.notice("No agent instruction files in this notes folder.");
      view.dispatch({ effects: showAgents.of({ rows: agentRows(found), note: agentNote(found) }) });
      getPanel(view, createAgents)?.dom.querySelector("input")?.focus();
    },
    () => current.notice("Margin could not read the agent files."),
  );
  return true;
};

export const agentFilesList = [shownAgents];
