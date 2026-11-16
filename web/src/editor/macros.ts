import { isolateHistory } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import type { CommandId, CommandSpec } from "../commands/keys";
import { minimalChange } from "./external";

/**
 * M32.6: Record Macro keeps each command of the table run until Stop Recording, and native keeps
 * the list in `.margin/macros/<name>.json`. A macro runs its commands again in order and stops at
 * the first that does nothing. Its change goes in as one undo step. The commands run on the view,
 * then the state from before comes back and the whole change goes in as one transaction.
 */
export interface Macro {
  name: string;
  commands: string[];
}

let recorded: string[] | undefined;
let leftOut: string[] = [];

export function startRecording(): void {
  recorded = [];
  leftOut = [];
}

export function stopRecording(): string[] | undefined {
  const kept = recorded;
  recorded = undefined;
  return kept;
}

export function isRecording(): boolean {
  return recorded !== undefined;
}

/** A plugin's command and an AI row return before their answer comes, so no macro or hook can wait for one (M32.F1). */
export function answersLater(id: string): boolean {
  return id.startsWith("plugin.") || id.startsWith("ai.");
}

/** Keeps a command that ran, while recording. A macro's own commands are never kept, so no macro runs itself, and one that answers later is left out. */
export function recordRun(id: string): void {
  if (!recorded || id.startsWith("macro.")) return;
  if (!answersLater(id)) recorded.push(id);
  else if (!leftOut.includes(id)) leftOut.push(id);
}

/** The commands the last recording left out, each once, in the order they ran. */
export function leftOutOfRecording(): readonly string[] {
  return leftOut;
}

/** What a toast adds when a recording left commands out, or nothing. */
export function leftOutNote(titles: readonly string[]): string {
  if (titles.length === 0) return "";
  const named = titles.length === 1 ? titles[0] : `${titles.slice(0, -1).join(", ")} and ${titles[titles.length - 1]}`;
  return ` It leaves out ${named}, which ${titles.length === 1 ? "answers" : "answer"} later.`;
}

const prefix = "macro.run.";

export function macroCommandSpecs(list: readonly Macro[]): CommandSpec[] {
  return list.map(({ name }): CommandSpec => ({ id: `${prefix}${name}` as CommandId, title: name, place: "editor", owner: "web", group: "Macros", defaultKeys: [] }));
}

export function macroOf(id: string, list: readonly Macro[]): Macro | undefined {
  return id.startsWith(prefix) ? list.find(({ name }) => name === id.slice(prefix.length)) : undefined;
}

/** Runs each command in turn and gives the id of the one it stopped at, or undefined when all ran. */
export function runMacro(view: EditorView, commands: readonly string[], run: (id: string, view: EditorView) => boolean): string | undefined {
  const before = view.state;
  let stopped: string | undefined;
  for (const id of commands) {
    if (!run(id, view)) {
      stopped = id;
      break;
    }
  }
  const after = view.state;
  const change = minimalChange(before.doc.toString(), after.doc.toString());
  if (!change) return stopped;
  view.setState(before);
  view.dispatch({ changes: change, selection: after.selection, userEvent: "input.macro", annotations: isolateHistory.of("full"), scrollIntoView: true });
  return stopped;
}
