import type { EditorView } from "@codemirror/view";
import type { AIClaudeState, AIContextRow, AIPrepared, WebToNative } from "../bridge/protocol";
import { aiAsks, aiShapes } from "./commands";
import { below, firstWords, titleLanding } from "./landing";
import { addedDetails, maskProtected, onlyProtected, widenToPassages } from "./protect";
import { connectCancel, endProposal, money, openProposal, stopRun } from "./proposal";
import { scopeOf, wideScope } from "./scope";

export interface AIHost {
  post(message: WebToNative): void;
  /** Native's answer on whether this note may go, and what would go with it. */
  prepare(): Promise<AIPrepared>;
  /** The list of AI commands, which ⌘J, the popover and the slash menu all open. */
  openMenu(view: EditorView): void;
  /** Asks one question over the panel, and answers with what the user typed. */
  ask(question: string, answer: (text: string) => void): void;
}

let host: AIHost | undefined;
let nextRun = 1;
/** Past this many words a selection is no longer a passage the user read, so Claude's bar shows. */
const longSelection = 1000;
/** A title needs the start of a note, and this much fits the on-device model in one call. */
const titleWords = 1000;
let claude: AIClaudeState | undefined;

/** Which provider a run goes to, and what Claude costs. Undefined means on this Mac. */
export function setClaude(next: AIClaudeState | undefined): void {
  claude = next;
}

/** What a rewrite of `text` should cost: as many tokens out as in, at four bytes a token. Context only goes in, and a first run writes it to the cache. */
function estimate(text: string, context: readonly AIContextRow[], { rates }: AIClaudeState): string {
  const tokens = new TextEncoder().encode(text).length / 4;
  const read = context.reduce((sum, { bytes }) => sum + bytes, 0) / 4;
  return money((tokens * rates.input + read * rates.cacheWrite + tokens * rates.output) / 1_000_000);
}

export function connectAI(next: AIHost): void {
  host = next;
  connectCancel((run) => next.post({ type: "aiCancel", run }));
}

export function openAIMenu(view: EditorView): void {
  if (!view.state.readOnly) host?.openMenu(view);
}

/** The answer comes before the note is read, so what goes is what the note holds once it arrives. */
async function start(view: EditorView, command: string, detail?: string): Promise<void> {
  const prepared = await host?.prepare();
  if (prepared === undefined) return;
  const { refusal, context } = prepared;
  stopRun(view);
  const shape = aiShapes[command];
  const scope = shape ? wideScope(view.state, shape.reads) : scopeOf(view.state);
  const { kind } = scope;
  const { from, to } = widenToPassages(view.state.doc.toString(), scope.from, scope.to);
  const { text: masked, passages } = maskProtected(view.state.sliceDoc(from, to));
  const text = shape?.lands === "title" ? firstWords(masked, titleWords) : masked;
  // New text changes nothing, so only what it adds to its source needs a second look. A title is one line the user reads whole.
  const landing =
    shape?.lands === "below" ? { ...below(view.state.doc.toString(), to), flagsOf: (insert: string) => addedDetails(text, insert) } : shape?.lands === "title" ? { ...titleLanding(view.state.doc.toString()), flagsOf: () => [] } : {};
  const run = nextRun;
  nextRun += 1;
  const send = () => host?.post({ type: "aiRun", run, command, scope: kind, text, ...(detail === undefined ? {} : { detail }) });
  const stops = refusal ?? (onlyProtected(text) ? "This text is protected, so it stays out of AI." : undefined);
  if (stops !== undefined) {
    view.dispatch({ effects: [openProposal.of({ run, from, to, passages }), endProposal.of({ run, finish: { kind: "failed", reason: stops } })] });
    return;
  }
  const words = text.split(/\s+/).filter(Boolean).length;
  const asks = kind !== "selection" || words > longSelection || context.length > 0;
  const named = new Intl.ListFormat("en-US").format([`this ${kind}`, ...context.map(({ title }) => title)]);
  const total = context.reduce((sum, row) => sum + row.words, words);
  const asking = claude && asks ? `Claude gets ${named}, ${total.toLocaleString("en-US")} words, an estimated cost of ${estimate(text, context, claude)}.` : undefined;
  view.dispatch({ effects: openProposal.of({ run, from, to, passages, ...landing, ...(claude ? { claude } : {}), ...(asking === undefined ? {} : { asking, send }) }) });
  if (asking === undefined) send();
}

/** Runs an AI command on the selection, the caret's section or the note, after any question it has. */
export function runAI(view: EditorView, command: string): void {
  if (view.state.readOnly) return;
  const question = aiAsks[command];
  if (question === undefined) void start(view, command);
  else host?.ask(question, (detail) => void start(view, command, detail));
}
