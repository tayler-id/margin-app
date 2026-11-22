import { isolateHistory } from "@codemirror/commands";
import { Annotation, ChangeSet, type ChangeDesc, type EditorState, Prec, StateEffect, StateField, type Transaction } from "@codemirror/state";
import { Decoration, EditorView, keymap, showTooltip, WidgetType } from "@codemirror/view";
import type { AIClaudeState, AIFinishRow, AIUsageRow, AuthorshipSource } from "../bridge/protocol";
import { aiWritten } from "./authorship";
import { diffHunks } from "./diff";
import { type ProtectedChange, type ProtectedKind, protectedChanges, protectedRanges, unmaskProtected } from "./protect";

export interface Hunk {
  id: number;
  /** Where it applies in the note now. */
  from: number;
  to: number;
  /** Where it sat in the text the run read, which is what the proposal draws. */
  baseFrom: number;
  baseTo: number;
  insert: string;
  state: "pending" | "accepted" | "rejected" | "stale";
  /** Protected details it changes. Accept All leaves a flagged hunk for the user to accept alone. */
  flags: readonly ProtectedChange[];
}

export type ProposalStatus = "asking" | "writing" | "done" | "stopped" | "short" | "refused" | "failed";

export interface Proposal {
  run: number;
  from: number;
  to: number;
  base: string;
  reply: string;
  /** What marked passages went out as placeholders for. */
  passages: readonly string[];
  /** How the reply sits in the note, when it does not rewrite `base`. */
  frame?: (reply: string) => string;
  /** What a hunk must show the user, when it does not rewrite `base`. */
  flagsOf?: (base: string, insert: string) => readonly ProtectedChange[];
  /** Whether a finished reply has the shape its command promised, or why not when the command has its own words for it. */
  check?: (reply: string) => Promise<boolean | string>;
  /** Shows the reply beside the text, to read and maybe insert, instead of as a change to review. */
  popover?: boolean;
  /** Takes a finished reply somewhere else, and says whether it could. The raw reply never shows. */
  onDone?: (view: EditorView, reply: string) => boolean;
  /** What shows in place of the reply while it comes, for a run with `onDone`. */
  waiting?: string;
  status: ProposalStatus;
  message?: string;
  /** Claude's model and rates. Absent means the run stays on this Mac. */
  claude?: AIClaudeState;
  /** The connection Import Schema read. No AI wrote this text, so Accept records none. */
  fromConnection?: string;
  /** The repository lines Update Snippet read (M36.5), which no AI wrote either. */
  fromRepository?: string;
  /** What the user is asked before anything leaves, and what sends it. */
  asking?: string;
  send?: () => void;
  usage?: AIUsageRow;
  hunks: readonly Hunk[];
  /** Every edit to the note since the run started, and where the text began then, so a hunk knows where it landed. */
  edits: ChangeDesc;
  origin: number;
  sideBySide: boolean;
  editing?: number;
}

export const openProposal = StateEffect.define<{ run: number; from: number; to: number; passages?: readonly string[]; frame?: (reply: string) => string; flagsOf?: (base: string, insert: string) => readonly ProtectedChange[]; check?: (reply: string) => Promise<boolean | string>; popover?: boolean; onDone?: (view: EditorView, reply: string) => boolean; waiting?: string; claude?: AIClaudeState; asking?: string; send?: () => void; fromConnection?: string; fromRepository?: string }>();
export const growProposal = StateEffect.define<{ run: number; text: string }>();
export const endProposal = StateEffect.define<{ run: number; finish: AIFinishRow; usage?: AIUsageRow }>();
const sendProposal = StateEffect.define<null>();
const stopProposal = StateEffect.define<null>();
const markHunk = StateEffect.define<{ id: number; state: Hunk["state"] }>();
const reviseHunk = StateEffect.define<{ id: number; insert: string }>();
const editHunk = StateEffect.define<number | null>();
const showSideBySide = StateEffect.define<null>();
const closeProposal = StateEffect.define<null>();

/** The note changed on disk, so no hunk's text can be trusted. */
export const staleProposal = StateEffect.define<null>();

/** Marks a change the proposal made itself, which no hunk counts as the user's edit. */
const accepting = Annotation.define<boolean>();

/** Whether `changes` altered text inside the range. An edit right beside it leaves it whole. */
function overlaps(changes: ChangeDesc, from: number, to: number): boolean {
  let hit = false;
  changes.iterChangedRanges((changedFrom, changedTo) => {
    if (changedFrom < to && changedTo > from) hit = true;
  });
  return hit;
}

/** The reply with the ending the text had, since a model drops or adds a final newline as it likes. */
function replyOf({ reply, passages, base, frame }: Proposal): string {
  const text = unmaskProtected(reply.trimEnd(), passages);
  return frame ? frame(text) : text + base.slice(base.trimEnd().length);
}

/** The reply's hunks, placed where they sit in the note now. A partial reply says nothing about the text it never reached. */
function hunksOf(proposal: Proposal, partial: boolean): Hunk[] {
  // A framed reply is the whole of the change, so no reply means no change.
  if (proposal.frame && proposal.reply.trim() === "") return [];
  const found = diffHunks(proposal.base, replyOf(proposal));
  const last = found.at(-1);
  if (partial && last && last.to >= proposal.base.trimEnd().length && last.insert === "") found.pop();
  const guarded = protectedRanges(proposal.base);
  // A placeholder the reply repeated is still in a hunk here, and it must never reach the note.
  const allowed = found.filter(({ from, to, insert }) => !guarded.some((range) => from <= range.to && to >= range.from) && !insert.includes("⟦margin-protected-"));
  return allowed.map(({ from, to, insert }, at) => {
    const [start, end] = [proposal.origin + from, proposal.origin + to];
    const landed = proposal.edits.mapPos(start, 1);
    return {
      id: at + 1,
      from: landed,
      to: Math.max(landed, proposal.edits.mapPos(end, -1)),
      baseFrom: from,
      baseTo: to,
      insert,
      state: overlaps(proposal.edits, start, end) ? "stale" : "pending",
      flags: proposal.flagsOf ? proposal.flagsOf(proposal.base.slice(from, to), insert) : protectedChanges(proposal.base.slice(from, to), insert),
    };
  });
}

function settled(proposal: Proposal, status: ProposalStatus, message?: string): Proposal {
  const { message: _old, ...rest } = proposal;
  const next: Proposal = { ...rest, status, ...(message === undefined ? {} : { message }) };
  return { ...next, hunks: hunksOf(next, status !== "done") };
}

function ended(proposal: Proposal, { kind, reason }: AIFinishRow): Proposal {
  if (proposal.status !== "writing") return proposal;
  switch (kind) {
    case "done":
      return settled(proposal, "done");
    case "cancelled":
      return settled(proposal, "stopped");
    case "length":
      return settled(proposal, "short");
    case "refused":
      return settled(proposal, "refused", reason);
    case "failed":
      return settled(proposal, "failed", reason);
  }
}

function mapped(proposal: Proposal, tr: Transaction): Proposal {
  const ownEdit = tr.annotation(accepting) === true;
  return {
    ...proposal,
    from: tr.changes.mapPos(proposal.from, -1),
    to: tr.changes.mapPos(proposal.to, 1),
    edits: proposal.edits.composeDesc(tr.changes.desc),
    hunks: proposal.hunks.map((hunk) => {
      const from = tr.changes.mapPos(hunk.from, 1);
      return {
        ...hunk,
        from,
        to: Math.max(from, tr.changes.mapPos(hunk.to, -1)),
        state: hunk.state === "pending" && !ownEdit && overlaps(tr.changes, hunk.from, hunk.to) ? "stale" : hunk.state,
      };
    }),
  };
}

export const proposalField = StateField.define<Proposal | null>({
  create: () => null,
  update(value, tr) {
    let next = value && tr.docChanged ? mapped(value, tr) : value;
    for (const effect of tr.effects) {
      if (effect.is(openProposal)) {
        const { run, from, to, passages = [], frame, flagsOf, check, popover, onDone, waiting, claude, asking, send, fromConnection, fromRepository } = effect.value;
        next = {
          run,
          from,
          to,
          base: tr.state.sliceDoc(from, to),
          reply: "",
          passages,
          ...(frame ? { frame } : {}),
          ...(flagsOf ? { flagsOf } : {}),
          ...(check ? { check } : {}),
          ...(popover ? { popover } : {}),
          ...(onDone ? { onDone } : {}),
          ...(waiting === undefined ? {} : { waiting }),
          status: asking === undefined ? "writing" : "asking",
          ...(claude ? { claude } : {}),
          ...(fromConnection === undefined ? {} : { fromConnection }),
          ...(fromRepository === undefined ? {} : { fromRepository }),
          ...(asking === undefined ? {} : { asking }),
          ...(send ? { send } : {}),
          hunks: [],
          edits: ChangeSet.empty(tr.state.doc.length),
          origin: from,
          sideBySide: false,
        };
      } else if (effect.is(closeProposal)) {
        next = null;
      } else if (next) {
        if (effect.is(growProposal) && effect.value.run === next.run && next.status === "writing") next = { ...next, reply: next.reply + effect.value.text };
        if (effect.is(endProposal) && effect.value.run === next.run) {
          next = ended(next, effect.value.finish);
          if (effect.value.usage) next = { ...next, usage: effect.value.usage };
        }
        if (effect.is(sendProposal)) next = { ...next, status: "writing" };
        if (effect.is(stopProposal) && next.status === "writing") next = settled(next, "stopped");
        if (effect.is(showSideBySide)) next = { ...next, sideBySide: !next.sideBySide };
        if (effect.is(staleProposal)) next = { ...next, hunks: next.hunks.map((hunk) => (hunk.state === "pending" ? { ...hunk, state: "stale" } : hunk)) };
        if (effect.is(editHunk)) {
          const { editing: _old, ...rest } = next;
          next = effect.value === null ? rest : { ...rest, editing: effect.value };
        }
        if (effect.is(markHunk)) next = { ...next, hunks: next.hunks.map((hunk) => (hunk.id === effect.value.id ? { ...hunk, state: effect.value.state } : hunk)) };
        if (effect.is(reviseHunk)) next = { ...next, hunks: next.hunks.map((hunk) => (hunk.id === effect.value.id ? { ...hunk, insert: effect.value.insert } : hunk)) };
      }
    }
    return next;
  },
  provide: (field) => [
    EditorView.decorations.compute([field], (state) => {
      const proposal = state.field(field);
      if (!proposal || proposal.popover) return Decoration.none;
      const at = state.doc.lineAt(Math.min(proposal.to, state.doc.length)).to;
      return Decoration.set([Decoration.widget({ widget: new ProposalWidget(proposal), block: true, side: 1 }).range(at)]);
    }),
    showTooltip.compute([field], (state) => {
      const proposal = state.field(field);
      if (!proposal?.popover) return null;
      return { pos: proposal.to, above: false, create: (view) => ({ dom: new ProposalWidget(proposal).toDOM(view) }) };
    }),
  ],
});

const pendingIn = (proposal: Proposal) => proposal.hunks.filter(({ state }) => state === "pending");

function closeIfSettled(view: EditorView): void {
  const proposal = view.state.field(proposalField);
  if (proposal && proposal.status !== "writing" && proposal.hunks.length > 0 && pendingIn(proposal).length === 0) view.dispatch({ effects: closeProposal.of(null) });
}

/** The annotations Accept puts on its change: AI text is recorded beside the note, and a schema import is not AI text. */
function acceptedAs({ claude, fromConnection, fromRepository }: Proposal) {
  return [isolateHistory.of("full"), accepting.of(true), ...(fromConnection === undefined && fromRepository === undefined ? [aiWritten.of(author(claude))] : [])];
}

/** What wrote the text, for the note's authorship record. */
export function author(claude?: AIClaudeState): AuthorshipSource {
  const at = new Date().toISOString();
  return claude ? { kind: "ai", provider: "claude", model: claude.model, at } : { kind: "ai", provider: "onDevice", model: "SystemLanguageModel", at };
}

export function acceptHunk(view: EditorView, id: number): void {
  const proposal = view.state.field(proposalField);
  const hunk = proposal?.hunks.find((candidate) => candidate.id === id);
  if (!proposal || hunk?.state !== "pending" || view.state.readOnly) return;
  view.dispatch({
    changes: { from: hunk.from, to: hunk.to, insert: hunk.insert },
    effects: markHunk.of({ id, state: "accepted" }),
    annotations: acceptedAs(proposal),
    userEvent: "input.ai",
  });
  closeIfSettled(view);
}

function reject(view: EditorView, id: number): void {
  view.dispatch({ effects: markHunk.of({ id, state: "rejected" }) });
  closeIfSettled(view);
}

/** Every pending hunk that changes no protected detail, in one undo step. Flagged hunks stay for the user. */
export function acceptAll(view: EditorView): boolean {
  const proposal = view.state.field(proposalField, false);
  if (!proposal || proposal.status === "writing" || view.state.readOnly) return false;
  const pending = pendingIn(proposal);
  if (pending.length === 0) return false;
  const clear = pending.filter(({ flags }) => flags.length === 0);
  view.dispatch({
    changes: clear.map(({ from, to, insert }) => ({ from, to, insert })),
    effects: clear.length === pending.length ? closeProposal.of(null) : clear.map(({ id }) => markHunk.of({ id, state: "accepted" })),
    annotations: acceptedAs(proposal),
    userEvent: "input.ai",
  });
  return true;
}

let cancelRun: (run: number) => void = () => {};

/** Tells the proposal how to stop a run on the native side. */
export function connectCancel(cancel: (run: number) => void): void {
  cancelRun = cancel;
}

/** Stops a run that is writing, keeping what arrived. */
export function stopRun(view: EditorView): boolean {
  const proposal = view.state.field(proposalField, false);
  if (proposal?.status !== "writing") return false;
  view.dispatch({ effects: stopProposal.of(null) });
  cancelRun(proposal.run);
  return true;
}

function discard(view: EditorView): boolean {
  if (!view.state.field(proposalField, false)) return false;
  stopRun(view);
  view.dispatch({ effects: closeProposal.of(null) });
  return true;
}

export const flagWords: Readonly<Record<ProtectedKind, string>> = { number: "Number", date: "Date", url: "Link", code: "Code", name: "Name", requirement: "Requirement" };

const statusWords: Readonly<Record<ProposalStatus, string>> = { asking: "Before this leaves your Mac", writing: "Writing", done: "Proposal", stopped: "Stopped", short: "Reply cut short", refused: "Declined", failed: "Could not finish" };

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, title: string, run: () => void): HTMLButtonElement {
  const node = element("button", "cm-proposal-button", title);
  node.type = "button";
  node.setAttribute("aria-label", label);
  node.addEventListener("mousedown", (event) => event.preventDefault());
  node.addEventListener("click", run);
  return node;
}

function drawHunk(view: EditorView, proposal: Proposal, hunk: Hunk): HTMLElement {
  const holder = element("span", `cm-proposal-hunk cm-proposal-${hunk.state}`);
  const removed = proposal.base.slice(hunk.baseFrom, hunk.baseTo);
  if (removed) holder.append(element("del", "cm-proposal-del", removed));
  if (proposal.editing === hunk.id) {
    const field = element("textarea", "cm-proposal-edit");
    field.value = hunk.insert;
    field.rows = 1;
    field.setAttribute("aria-label", `Edit change ${hunk.id}`);
    field.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape") view.dispatch({ effects: editHunk.of(null) });
      if (event.key !== "Enter") return;
      event.preventDefault();
      view.dispatch({ effects: [reviseHunk.of({ id: hunk.id, insert: field.value }), editHunk.of(null)] });
    });
    holder.append(field);
    return holder;
  }
  if (hunk.insert) holder.append(element("ins", "cm-proposal-ins", hunk.insert));
  if (hunk.state === "pending") {
    const actions = element("span", "cm-proposal-actions");
    actions.append(
      button(`Accept change ${hunk.id}`, "✓", () => acceptHunk(view, hunk.id)),
      button(`Reject change ${hunk.id}`, "✕", () => reject(view, hunk.id)),
      button(`Edit change ${hunk.id}`, "✎", () => view.dispatch({ effects: editHunk.of(hunk.id) })),
    );
    holder.append(actions);
  }
  if (hunk.state === "stale") holder.append(element("span", "cm-proposal-note", "Text changed"));
  if (hunk.state === "pending") {
    for (const kind of new Set(hunk.flags.map((flag) => flag.kind))) holder.append(element("span", "cm-proposal-flag", `! ${flagWords[kind]} changed`));
  }
  return holder;
}

function drawBody(view: EditorView, proposal: Proposal): HTMLElement {
  if (proposal.onDone) return element("div", "cm-proposal-text", proposal.status === "writing" ? (proposal.waiting ?? "Reading the note") : "");
  if (proposal.status === "writing" || proposal.popover) return element("div", "cm-proposal-text", unmaskProtected(proposal.reply, proposal.passages));
  if (proposal.sideBySide) {
    const both = element("div", "cm-proposal-both");
    both.append(element("div", "cm-proposal-before", proposal.base), element("div", "cm-proposal-after", replyOf(proposal)));
    return both;
  }
  const body = element("div", "cm-proposal-text");
  let at = 0;
  for (const hunk of proposal.hunks) {
    body.append(proposal.base.slice(at, hunk.baseFrom), drawHunk(view, proposal, hunk));
    at = hunk.baseTo;
  }
  if (proposal.hunks.length > 0) body.append(proposal.base.slice(at));
  return body;
}

export const money = (dollars: number) => (dollars < 0.01 ? "under $0.01" : `about $${dollars.toFixed(2)}`);

/** The line under a proposal: that the text stayed, or what the run cost. */
function whereItWent({ claude, usage, fromConnection, fromRepository }: Proposal): string | null {
  const from = fromConnection ?? fromRepository;
  if (from !== undefined) return `From ${from}`;
  if (!claude) return "Stays on this Mac";
  if (!usage) return null;
  const { input, output, cacheRead, cacheWrite } = usage;
  const { rates } = claude;
  const dollars = (input * rates.input + output * rates.output + cacheRead * rates.cacheRead + cacheWrite * rates.cacheWrite) / 1_000_000;
  return `${(input + cacheRead + cacheWrite).toLocaleString("en-US")} tokens in, ${output.toLocaleString("en-US")} out, ${money(dollars)}. An estimate from prices of ${claude.pricesDate}.`;
}

class ProposalWidget extends WidgetType {
  constructor(private readonly proposal: Proposal) {
    super();
  }

  override eq(other: ProposalWidget): boolean {
    return other.proposal === this.proposal;
  }

  toDOM(view: EditorView): HTMLElement {
    const { proposal } = this;
    const dom = element("section", proposal.popover ? "cm-proposal cm-proposal-popover" : "cm-proposal");
    dom.setAttribute("role", "region");
    dom.setAttribute("aria-label", proposal.fromConnection !== undefined ? `Schema from ${proposal.fromConnection}` : proposal.fromRepository !== undefined ? `Snippet from ${proposal.fromRepository}` : "AI proposal");
    const head = element("header", "cm-proposal-head");
    const reading = proposal.fromConnection !== undefined && proposal.status === "writing";
    head.append(element("span", "cm-proposal-kicker", reading ? "Reading" : proposal.popover && proposal.status === "done" ? "Explanation" : statusWords[proposal.status]));
    if (proposal.status === "asking") {
      const send = button("Send", "Send", () => sendAsked(view));
      send.title = "Send ⌘↩";
      head.append(send, button("Cancel", "Cancel", () => discard(view)));
    } else if (proposal.status === "writing") {
      head.append(button("Stop", "Stop", () => stopRun(view)));
    } else if (proposal.popover) {
      if (pendingIn(proposal).length > 0) head.append(button("Insert", "Insert", () => acceptAll(view)));
      head.append(button("Close", "Close", () => discard(view)));
    } else {
      if (pendingIn(proposal).length > 0) head.append(button("Accept All", "Accept All", () => acceptAll(view)));
      if (proposal.hunks.length > 0) head.append(button("Side by Side", "Side by Side", () => view.dispatch({ effects: showSideBySide.of(null) })));
      head.append(button("Discard", "Discard", () => discard(view)));
    }
    dom.append(head);
    if (proposal.message) dom.append(element("p", "cm-proposal-message", proposal.message));
    if (proposal.asking !== undefined && proposal.status === "asking") {
      dom.append(element("p", "cm-proposal-message", proposal.asking));
      return dom;
    }
    dom.append(drawBody(view, proposal));
    const where = whereItWent(proposal);
    if (where) dom.append(element("p", "cm-proposal-usage", where));
    return dom;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

/** Sends what Claude's question shows, as its Send button does (M23.7). */
function sendAsked(view: EditorView): boolean {
  const proposal = view.state.field(proposalField, false);
  if (proposal?.status !== "asking") return false;
  view.dispatch({ effects: sendProposal.of(null) });
  proposal.send?.();
  return true;
}

/** The proposal and its keys, above the table so Esc and ⌘↩ reach it first. */
export const proposal = [
  proposalField,
  Prec.highest(
    keymap.of([
      { key: "Escape", run: (view) => stopRun(view) || discard(view) },
      { key: "Mod-Enter", run: (view) => sendAsked(view) || acceptAll(view) },
    ]),
  ),
];

/** Closes the proposal once its reply has gone elsewhere. */
export function closeProposalIn(view: EditorView): void {
  view.dispatch({ effects: closeProposal.of(null) });
}

/** For tests and the run: whether a state holds a proposal. */
export const proposalOf = (state: EditorState): Proposal | null => state.field(proposalField, false) ?? null;
