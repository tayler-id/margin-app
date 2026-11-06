import type { EditorView } from "@codemirror/view";
import type { WebToNative } from "../bridge/protocol";
import { aiAsks } from "./commands";
import { maskProtected } from "./protect";
import { connectCancel, openProposal, stopRun } from "./proposal";
import { scopeOf } from "./scope";

export interface AIHost {
  post(message: WebToNative): void;
  /** The list of AI commands, which ⌘J, the popover and the slash menu all open. */
  openMenu(view: EditorView): void;
  /** Asks one question over the panel, and answers with what the user typed. */
  ask(question: string, answer: (text: string) => void): void;
}

let host: AIHost | undefined;
let nextRun = 1;

export function connectAI(next: AIHost): void {
  host = next;
  connectCancel((run) => next.post({ type: "aiCancel", run }));
}

export function openAIMenu(view: EditorView): void {
  host?.openMenu(view);
}

function start(view: EditorView, command: string, detail?: string): void {
  stopRun(view);
  const { kind, from, to } = scopeOf(view.state);
  const { text, passages } = maskProtected(view.state.sliceDoc(from, to));
  view.dispatch({ effects: openProposal.of({ run: nextRun, from, to, passages }) });
  host?.post({ type: "aiRun", run: nextRun, command, scope: kind, text, ...(detail === undefined ? {} : { detail }) });
  nextRun += 1;
}

/** Runs an AI command on the selection, the caret's section or the note, after any question it has. */
export function runAI(view: EditorView, command: string): void {
  const question = aiAsks[command];
  if (question === undefined) start(view, command);
  else host?.ask(question, (detail) => start(view, command, detail));
}
