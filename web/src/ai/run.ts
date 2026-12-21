import { openChat } from "./chat-pane";
import type { EditorView } from "@codemirror/view";
import { savedProblem } from "../commands/registry";
import type { AcrossEdit, AcrossNotes, AcrossResult, AgentProposal, AskNotes, DependsRow, AIClaudeState, AIContextRow, AIFinishRow, AIPrepared, AIUsageRow, WebToNative } from "../bridge/protocol";
import { type AcrossHost, dropProposalReview, openAcross, openFill, proposeUpdate, reviewProposals, undoAcross } from "./across";
import { openAsk } from "./ask";
import { stateFor } from "./command-models";
import { parses } from "./check";
import { aiAsks, type AIShape, aiShapes } from "./commands";
import { below, firstWords, titleLanding } from "./landing";
import { addedDetails, filledChanges, maskProtected, onlyProtected, reshapedChanges, widenToPassages, withoutProtected } from "./protect";
import { author, closeProposalIn, connectCancel, endProposal, money, openProposal, proposalOf, stopRun } from "./proposal";
import { type ChoiceWords, chooseFrom, chooseNote, showChecks, showDepends, showFindings } from "./review";
import { type AIScope, blockScope, scopeOf, wideScope } from "./scope";
import { describeImage } from "../editor/describe-image";

export interface AIHost {
  post(message: WebToNative): void;
  /** Native's answer on whether this note may go, and what would go with it. */
  prepare(): Promise<AIPrepared>;
  /** The list of AI commands, which ⌘J, the popover and the slash menu all open. */
  openMenu(view: EditorView): void;
  /** Asks one question over the panel, and answers with what the user typed. */
  ask(question: string, answer: (text: string) => void): void;
  notes(): Promise<readonly string[]>;
  askRead(question: string): Promise<AskNotes>;
  dependsRead(): Promise<readonly DependsRow[]>;
  /** Opens a note by a wiki link's target. */
  showNote(target: string): void;
  /** The open note's id. */
  openNote(): string;
  /** Every template, printed as text for the open note, for Draft from Template. */
  templates(): readonly { name: string; text: string }[];
  readAcross(ids: readonly string[]): Promise<AcrossNotes>;
  applyAcross(edits: readonly AcrossEdit[]): Promise<AcrossResult>;
  undoAcross(): Promise<AcrossResult>;
  focus(): void;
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

export const claudeState = (): AIClaudeState | undefined => claude;

/**
 * What a rewrite of `text` should cost: as many tokens out as in, at four bytes a token. Native's
 * instructions and the run's detail go in too (M25-P3-2). Context only goes in, and a first run
 * writes it to the cache. Thinking is billed as output and cannot be told ahead, so the bar says so.
 */
export function estimate(text: string, detail: string | undefined, context: readonly AIContextRow[], { rates, promptBytes = 0 }: AIClaudeState, runs = 1, searches = 0): string {
  const bytes = new TextEncoder();
  const tokens = bytes.encode(text).length / 4;
  const asked = ((bytes.encode(detail ?? "").length + promptBytes) * runs) / 4;
  const read = context.reduce((sum, { bytes }) => sum + bytes, 0) / 4;
  // M41.20: each web search costs $10 per 1,000.
  return money(((tokens + asked) * rates.input + read * rates.cacheWrite + tokens * rates.output) / 1_000_000 + searches * 0.01);
}

/** A run number no other proposal holds, for a proposal that is not an AI run. */
export function takeRun(): number {
  nextRun += 1;
  return nextRun - 1;
}

export function connectAI(next: AIHost): void {
  host = next;
  connectCancel((run) => next.post({ type: "aiCancel", run }));
}

function acrossHost(next: AIHost, command = "ai.across"): AcrossHost {
  return {
    post: (message) => next.post(message),
    notes: () => next.notes(),
    read: (ids) => next.readAcross(ids),
    apply: (edits) => next.applyAcross(edits),
    undo: () => next.undoAcross(),
    nextRun: () => {
      nextRun += 1;
      return nextRun - 1;
    },
    restore: () => next.focus(),
    author: () => author(stateFor(claude, command)),
    estimate,
    claude: () => stateFor(claude, command),
  };
}

export function openAIMenu(view: EditorView): void {
  if (!view.state.readOnly) host?.openMenu(view);
}

function scopeFor(state: EditorView["state"], reads: AIShape["reads"]): AIScope | null {
  if (reads === undefined) return scopeOf(state);
  return reads === "block" ? blockScope(state) : wideScope(state, reads);
}

/** The answer comes before the note is read, so what goes is what the note holds once it arrives. */
async function start(view: EditorView, command: string, detail?: string, read?: AIContextRow, done?: (view: EditorView, reply: string) => boolean, span?: { from: number; to: number }): Promise<void> {
  const asked = view.state.doc;
  const prepared = await host?.prepare();
  if (prepared === undefined) return;
  // A place given with the run is a place in the note as it was. After an edit it is somewhere else, so nothing goes.
  if (span && view.state.doc !== asked) return;
  const { refusal } = prepared;
  const context = [...prepared.context, ...(read ? [read] : [])];
  stopRun(view);
  const shape = aiShapes[command];
  // A run for a place reads that place, whatever is selected by the time native has answered.
  const scope = span ? { kind: "selection" as const, ...span } : scopeFor(view.state, shape?.reads);
  if (scope === null) {
    const { head } = view.state.selection.main;
    view.dispatch({ effects: [openProposal.of({ run: nextRun, from: head, to: head }), endProposal.of({ run: nextRun, finish: { kind: "failed", reason: "Put the caret in a code block or equation." } })] });
    nextRun += 1;
    return;
  }
  const { kind } = scope;
  const { from, to } = widenToPassages(view.state.doc.toString(), scope.from, scope.to);
  const { text: masked, passages } = maskProtected(view.state.sliceDoc(from, to));
  const text = shape?.lands === "title" ? firstWords(masked, titleWords) : masked;
  // New text changes nothing, so only what it adds to its source needs a second look. A title is one line the user reads whole.
  const doc = view.state.doc.toString();
  const under = below(doc, to);
  const heading = shape?.heading;
  const landings = {
    over: shape?.check ? { flagsOf: reshapedChanges } : shape?.fills ? { flagsOf: (base: string, insert: string) => filledChanges(base, insert, `${text}\n${detail ?? ""}`) } : {},
    below: { ...under, ...(heading === undefined ? {} : { frame: (reply: string) => under.frame(`## ${heading}\n\n${reply}`) }), flagsOf: shape?.checkedByRun ? () => [] : (_base: string, insert: string) => addedDetails(text, insert) },
    title: { ...titleLanding(doc), flagsOf: () => [] },
    popover: { ...below(doc, to), flagsOf: () => [], popover: true },
    list: { from: span?.to ?? view.state.selection.main.head, to: span?.to ?? view.state.selection.main.head, frame: () => "", popover: true, onDone: done ?? (command === "ai.checkAgainst" ? showChecks : showFindings), ...(shape?.waiting === undefined ? {} : { waiting: shape.waiting }) },
  };
  const landing = landings[shape?.lands ?? "over"];
  const check = shape?.check;
  const run = nextRun;
  nextRun += 1;
  const send = () => host?.post({ type: "aiRun", run, command, scope: kind, text, ...(detail === undefined ? {} : { detail }) });
  const stops = refusal ?? savedProblem(command) ?? (onlyProtected(text) || (shape?.picked === true && passages.length > 0) ? "This text is protected, so it stays out of AI." : undefined) ?? (shape?.needs === "transcript" && !transcriptTime.test(text) ? "Meeting Notes from Transcript reads a transcript with times, such as [01:15]. Transcribe Audio… writes one." : undefined);
  if (stops !== undefined) {
    view.dispatch({ effects: [openProposal.of({ run, from, to, passages }), endProposal.of({ run, finish: { kind: "failed", reason: stops } })] });
    return;
  }
  const words = text.split(/\s+/).filter(Boolean).length;
  const asks = shape?.picked === true || kind !== "selection" || words > longSelection || context.length > 0;
  const named = new Intl.ListFormat("en-US").format([`this ${scope.name ?? kind}`, ...context.map(({ title }) => title)]);
  const total = context.reduce((sum, row) => sum + row.words, words);
  // M41.19: a command that names its own model is priced, and its proposal credited, as that model.
  const chosen = stateFor(claude, command);
  const asking = chosen && asks ? `${chosen.provider ?? "Claude"} gets ${named}, ${total.toLocaleString("en-US")} words, an estimated cost of ${estimate(text, detail, context, chosen)}, before thinking.` : undefined;
  view.dispatch({ effects: openProposal.of({ run, from, to, passages, ...landing, ...(check ? { check: (reply: string) => (shape?.empty !== undefined && reply.trim() === "" ? Promise.resolve(shape.empty) : parses(check, reply)) } : {}), ...(chosen ? { claude: chosen } : {}), ...(asking === undefined ? {} : { asking, send }) }) });
  if (asking === undefined) send();
}

/** Asks which note to check against, reads it under the folder's rules, and runs it over the open one. */
async function checkAgainst(view: EditorView, current: AIHost): Promise<void> {
  const open = current.openNote();
  chooseNote(view, (await current.notes()).filter((id) => id !== open), (id) => {
    void current.readAcross([id]).then(({ notes }) => {
      const [{ text, problem } = { text: undefined, problem: "Margin could not read that note." }] = notes;
      if (text === undefined) {
        const { head } = view.state.selection.main;
        const run = nextRun;
        nextRun += 1;
        view.dispatch({ effects: [openProposal.of({ run, from: head, to: head }), endProposal.of({ run, finish: { kind: "failed", reason: problem ?? "Margin could not read that note." } })] });
        return;
      }
      const sent = withoutProtected(text);
      void start(view, "ai.checkAgainst", sent, { title: id, words: sent.split(/\s+/).filter(Boolean).length, bytes: new TextEncoder().encode(sent).length });
    });
  });
}

const templateWords: ChoiceWords = { placeholder: "Choose a template", label: "Templates", none: "No templates", noMatch: "No matching templates" };

/**
 * Draft from Template (M18.6): asks which template, then drafts what the command reads into that
 * template's shape. The reply is a proposal like any other, so nothing changes until it is accepted.
 */
function draftFromTemplate(view: EditorView, current: AIHost): void {
  const templates = current.templates();
  chooseFrom(
    view,
    templates.map(({ name }) => name),
    templateWords,
    (name) => {
      const text = templates.find((template) => template.name === name)?.text;
      if (text === undefined) return;
      void start(view, "ai.draftFromTemplate", text, { title: `the ${name} template`, words: text.split(/\s+/).filter(Boolean).length, bytes: new TextEncoder().encode(text).length });
    },
  );
}

/** Lists the notes `depends:` flags, and proposes an update to the one the user chooses. */
async function needsReview(view: EditorView, current: AIHost): Promise<void> {
  showDepends(view, await current.dependsRead(), ({ id, target, dependency }) => {
    if (dependency === undefined) return;
    void current.readAcross([dependency]).then(({ notes }) => {
      const text = notes[0]?.text;
      if (text !== undefined) proposeUpdate(acrossHost(current), id, target, dependency, withoutProtected(text));
    });
  });
}

let waiting: readonly AgentProposal[] = [];

/** What agents have asked for and the user has not yet settled. */
export function setProposals(list: readonly AgentProposal[]): void {
  waiting = list;
  if (list.length === 0) dropProposalReview();
}

/** Opens the review of what agents sent. It needs no provider, so it works with AI off. */
export function openProposals(): void {
  const current = host;
  if (!current) return;
  const ids = waiting.map(({ id }) => id);
  reviewProposals(acrossHost(current), waiting, () => current.post({ type: "agentDone", ids }));
}

/** Fill Property with AI… from a base column's menu (M41.12): asks what to write, then fills `key` in each row's note. */
export function fillProperty(key: string, heading: string, ids: readonly string[]): void {
  const current = host;
  if (!current || ids.length === 0) return;
  current.ask(`What to write in ${heading}?`, (ask) => openFill(acrossHost(current, "ai.fillProperty"), key, ask, ids));
}

/** Ends a run, after checking the reply when its command promised a shape. */
export async function endRun(view: EditorView, end: { run: number; finish: AIFinishRow; usage?: AIUsageRow }): Promise<void> {
  const open = proposalOf(view.state);
  const ours = open?.run === end.run && end.finish.kind === "done";
  if (ours && open.onDone?.(view, open.reply)) {
    closeProposalIn(view);
    return;
  }
  const verdict = ours && open.onDone === undefined && open.check ? await open.check(open.reply) : true;
  const good = !ours || (open.onDone === undefined && verdict === true);
  view.dispatch({ effects: endProposal.of(good ? end : { ...end, finish: { kind: "failed", reason: typeof verdict === "string" ? verdict : "Did not parse" } }) });
}

/**
 * Runs a command for something that is not the note's own text (M23.7): Review's question about a
 * finding, over the statement at `span`, with the finding as the detail. `done` gets the whole
 * reply when the command answers outside the note, and a command that proposes needs none. It
 * goes the way every run goes, so the folder's rules, protected text and what Claude is shown to
 * get all hold. The finding is named in that question and its words are counted, since it goes too.
 */
export function runFor(view: EditorView, command: string, detail: string, span: { from: number; to: number }, done?: (reply: string) => void): void {
  void start(
    view,
    command,
    detail,
    { title: "the finding", words: detail.split(/\s+/).filter(Boolean).length, bytes: new TextEncoder().encode(detail).length },
    done &&
      ((_view, reply) => {
        done(reply);
        return true;
      }),
    span,
  );
}

/** A paragraph that starts with a transcript's time, `[mm:ss]` or `[h:mm:ss]`, as Transcribe Audio… writes it (M41.9). */
const transcriptTime = /^\[(\d+:)?\d{2}:\d{2}\] /m;

/** Runs an AI command on the selection, the caret's section or the note, after any question it has. */
export function runAI(view: EditorView, command: string): void {
  if (view.state.readOnly) return;
  const question = aiAsks[command];
  const current = host;
  if (!current) return;
  if (command === "ai.undoAcross") void undoAcross(acrossHost(current));
  else if (command === "ai.checkAgainst") void checkAgainst(view, current);
  else if (command === "ai.needsReview") void needsReview(view, current);
  else if (command === "ai.draftFromTemplate") draftFromTemplate(view, current);
  else if (command === "ai.reviewProposals") openProposals();
  else if (command === "ai.chat") openChat();
  else if (command === "ai.describeImage") describeImage(view);
  else if (command === "ai.ask") current.ask(question ?? "", (detail) => openAsk({ ...acrossHost(current, "ai.ask"), read: (text: string) => current.askRead(text), open: (target) => current.showNote(target) }, detail));
  else if (command === "ai.across") current.ask(question ?? "", (detail) => openAcross(acrossHost(current), detail));
  else if (question === undefined) void start(view, command);
  else current.ask(question, (detail) => void start(view, command, detail));
}
