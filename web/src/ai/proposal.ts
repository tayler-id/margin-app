import { isolateHistory } from "@codemirror/commands";
import { Annotation, ChangeSet, type ChangeDesc, type EditorState, Prec, StateEffect, StateField, type Transaction } from "@codemirror/state";
import { Decoration, EditorView, keymap, WidgetType } from "@codemirror/view";
import type { AIFinishRow } from "../bridge/protocol";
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

export type ProposalStatus = "writing" | "done" | "stopped" | "short" | "refused" | "failed";

export interface Proposal {
  run: number;
  from: number;
  to: number;
  base: string;
  reply: string;
  /** What marked passages went out as placeholders for. */
  passages: readonly string[];
  status: ProposalStatus;
  message?: string;
  hunks: readonly Hunk[];
  /** Every edit to the note since the run started, and where the text began then, so a hunk knows where it landed. */
  edits: ChangeDesc;
  origin: number;
  sideBySide: boolean;
  editing?: number;
}

export const openProposal = StateEffect.define<{ run: number; from: number; to: number; passages?: readonly string[] }>();
export const growProposal = StateEffect.define<{ run: number; text: string }>();
export const endProposal = StateEffect.define<{ run: number; finish: AIFinishRow }>();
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
const replyOf = ({ reply, passages, base }: Proposal) => unmaskProtected(reply.trimEnd(), passages) + base.slice(base.trimEnd().length);

/** The reply's hunks, placed where they sit in the note now. A partial reply says nothing about the text it never reached. */
function hunksOf(proposal: Proposal, partial: boolean): Hunk[] {
  const found = diffHunks(proposal.base, replyOf(proposal));
  const last = found.at(-1);
  if (partial && last && last.to >= proposal.base.trimEnd().length && last.insert === "") found.pop();
  const guarded = protectedRanges(proposal.base);
  const allowed = found.filter(({ from, to }) => !guarded.some((range) => from <= range.to && to >= range.from));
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
      flags: protectedChanges(proposal.base.slice(from, to), insert),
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
        const { run, from, to, passages = [] } = effect.value;
        next = { run, from, to, base: tr.state.sliceDoc(from, to), reply: "", passages, status: "writing", hunks: [], edits: ChangeSet.empty(tr.state.doc.length), origin: from, sideBySide: false };
      } else if (effect.is(closeProposal)) {
        next = null;
      } else if (next) {
        if (effect.is(growProposal) && effect.value.run === next.run && next.status === "writing") next = { ...next, reply: next.reply + effect.value.text };
        if (effect.is(endProposal) && effect.value.run === next.run) next = ended(next, effect.value.finish);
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
  provide: (field) =>
    EditorView.decorations.compute([field], (state) => {
      const proposal = state.field(field);
      if (!proposal) return Decoration.none;
      const at = state.doc.lineAt(Math.min(proposal.to, state.doc.length)).to;
      return Decoration.set([Decoration.widget({ widget: new ProposalWidget(proposal), block: true, side: 1 }).range(at)]);
    }),
});

const pendingIn = (proposal: Proposal) => proposal.hunks.filter(({ state }) => state === "pending");

function closeIfSettled(view: EditorView): void {
  const proposal = view.state.field(proposalField);
  if (proposal && proposal.status !== "writing" && proposal.hunks.length > 0 && pendingIn(proposal).length === 0) view.dispatch({ effects: closeProposal.of(null) });
}

export function acceptHunk(view: EditorView, id: number): void {
  const hunk = view.state.field(proposalField)?.hunks.find((candidate) => candidate.id === id);
  if (hunk?.state !== "pending") return;
  view.dispatch({
    changes: { from: hunk.from, to: hunk.to, insert: hunk.insert },
    effects: markHunk.of({ id, state: "accepted" }),
    annotations: [isolateHistory.of("full"), accepting.of(true)],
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
  if (!proposal || proposal.status === "writing") return false;
  const pending = pendingIn(proposal);
  const clear = pending.filter(({ flags }) => flags.length === 0);
  view.dispatch({
    changes: clear.map(({ from, to, insert }) => ({ from, to, insert })),
    effects: clear.length === pending.length ? closeProposal.of(null) : clear.map(({ id }) => markHunk.of({ id, state: "accepted" })),
    annotations: [isolateHistory.of("full"), accepting.of(true)],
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

const flagWords: Readonly<Record<ProtectedKind, string>> = { number: "Number", date: "Date", url: "Link", code: "Code", name: "Name", requirement: "Requirement" };

const statusWords: Readonly<Record<ProposalStatus, string>> = { writing: "Writing", done: "Proposal", stopped: "Stopped", short: "Reply cut short", refused: "Declined", failed: "Could not finish" };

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
  if (proposal.status === "writing") return element("div", "cm-proposal-text", unmaskProtected(proposal.reply, proposal.passages));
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

class ProposalWidget extends WidgetType {
  constructor(private readonly proposal: Proposal) {
    super();
  }

  override eq(other: ProposalWidget): boolean {
    return other.proposal === this.proposal;
  }

  toDOM(view: EditorView): HTMLElement {
    const { proposal } = this;
    const dom = element("section", "cm-proposal");
    dom.setAttribute("role", "region");
    dom.setAttribute("aria-label", "AI proposal");
    const head = element("header", "cm-proposal-head");
    head.append(element("span", "cm-proposal-kicker", statusWords[proposal.status]));
    if (proposal.status === "writing") {
      head.append(button("Stop", "Stop", () => stopRun(view)));
    } else {
      if (pendingIn(proposal).length > 0) head.append(button("Accept All", "Accept All", () => acceptAll(view)));
      if (proposal.hunks.length > 0) head.append(button("Side by Side", "Side by Side", () => view.dispatch({ effects: showSideBySide.of(null) })));
      head.append(button("Discard", "Discard", () => discard(view)));
    }
    dom.append(head);
    if (proposal.message) dom.append(element("p", "cm-proposal-message", proposal.message));
    dom.append(drawBody(view, proposal));
    return dom;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

/** The proposal and its keys, above the table so Esc and ⌘↩ reach it first. */
export const proposal = [
  proposalField,
  Prec.highest(
    keymap.of([
      { key: "Escape", run: (view) => stopRun(view) || discard(view) },
      { key: "Mod-Enter", run: acceptAll },
    ]),
  ),
];

/** For tests and the run: whether a state holds a proposal. */
export const proposalOf = (state: EditorState): Proposal | null => state.field(proposalField, false) ?? null;
