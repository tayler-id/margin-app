import type { EditorView } from "@codemirror/view";
import type { AIClaudeState, WebToNative } from "../bridge/protocol";
import { aiAsks } from "./commands";
import { maskProtected } from "./protect";
import { connectCancel, money, openProposal, stopRun } from "./proposal";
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
let claude: AIClaudeState | undefined;

/** Which provider a run goes to, and what Claude costs. Undefined means on this Mac. */
export function setClaude(next: AIClaudeState | undefined): void {
  claude = next;
}

/** What a rewrite of `text` should cost: as many tokens out as in, at four bytes a token. */
function estimate(text: string, { rates }: AIClaudeState): string {
  const tokens = new TextEncoder().encode(text).length / 4;
  return money((tokens * rates.input + tokens * rates.output) / 1_000_000);
}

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
  const run = nextRun;
  nextRun += 1;
  const send = () => host?.post({ type: "aiRun", run, command, scope: kind, text, ...(detail === undefined ? {} : { detail }) });
  const words = text.split(/\s+/).filter(Boolean).length;
  const asking = claude && kind !== "selection" ? `Claude gets this ${kind}, ${words.toLocaleString("en-US")} words, ${estimate(text, claude)}.` : undefined;
  view.dispatch({ effects: openProposal.of({ run, from, to, passages, ...(claude ? { claude } : {}), ...(asking === undefined ? {} : { asking, send }) }) });
  if (asking === undefined) send();
}

/** Runs an AI command on the selection, the caret's section or the note, after any question it has. */
export function runAI(view: EditorView, command: string): void {
  const question = aiAsks[command];
  if (question === undefined) start(view, command);
  else host?.ask(question, (detail) => start(view, command, detail));
}
