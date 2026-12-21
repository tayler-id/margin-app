import { EditorSelection, type EditorState, StateEffect, StateField } from "@codemirror/state";
import { EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { DependsRow } from "../bridge/protocol";
import { type JumpRow, jumpListPanel } from "../editor/list-panel";
import { type Check, type Finding, locate, readChecks, readFindings } from "./findings";

interface ReviewItem {
  title: string;
  kicker: string;
  detail: string;
  quote: string;
  /** Whether the row stays once its quote is gone, as a checklist item does. */
  stays: boolean;
  /** What choosing the row does, instead of going to its quote. */
  act?: () => void;
}

interface Review {
  label: string;
  placeholder: string;
  none: string;
  noMatch: string;
  items: readonly ReviewItem[];
  dropped: number;
}

const kindWords: Readonly<Record<Finding["kind"], string>> = {
  assumption: "Assumption",
  undefinedTerm: "Undefined term",
  contradiction: "Contradiction",
  duplicate: "Duplicate",
  counterargument: "Counterargument",
  noAcceptance: "No acceptance criteria",
  needsEvidence: "Needs evidence",
};

const statusWords: Readonly<Record<Check["status"], string>> = { pass: "Pass", fail: "Fail", cannotTell: "Cannot tell" };

const setReview = StateEffect.define<Review | null>();

const reviewField = StateField.define<Review | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(setReview)) return effect.value;
    return value;
  },
  provide: (field) => showPanel.from(field, (open) => (open ? createReview : null)),
});

interface ReviewRow extends JumpRow {
  /** Where its quote sits now. Absent when it has none. */
  place?: { from: number; to: number };
  act?: () => void;
}

function rowsOf(state: EditorState): ReviewRow[] {
  const doc = state.doc.toString();
  return (state.field(reviewField)?.items ?? []).flatMap(({ title, kicker, detail, quote, stays, act }): ReviewRow[] => {
    const place = locate(doc, quote);
    if (!place && !stays) return [];
    return [{ text: title, kicker, detail, ...(place ? { place } : {}), ...(act ? { act } : {}) }];
  });
}

function closeReview(view: EditorView): void {
  view.dispatch({ effects: setReview.of(null) });
  view.focus();
}

function createReview(view: EditorView): Panel {
  const review = view.state.field(reviewField);
  return jumpListPanel<ReviewRow>(view, {
    placeholder: review?.placeholder ?? "",
    label: review?.label ?? "",
    rows: rowsOf,
    none: review?.none ?? "",
    noMatch: review?.noMatch ?? "",
    note: () => {
      const dropped = view.state.field(reviewField)?.dropped ?? 0;
      if (dropped === 0) return "";
      return dropped === 1 ? "1 finding dropped, since its quote is not in the note" : `${dropped} findings dropped, since their quotes are not in the note`;
    },
    jump: ({ place, act }) => {
      if (act) {
        closeReview(view);
        act();
      }
      if (!place) return;
      view.dispatch({ selection: EditorSelection.range(place.from, place.to), effects: [setReview.of(null), EditorView.scrollIntoView(place.from, { y: "center" })] });
      view.focus();
    },
    close: () => closeReview(view),
  });
}

function open(view: EditorView, review: Review): void {
  view.dispatch({ effects: setReview.of(review) });
  getPanel(view, createReview)?.dom.querySelector("input")?.focus();
}

/** Opens the list from a reply, with the caret in its filter. False when the reply is not the promised shape. */
export function showFindings(view: EditorView, reply: string): boolean {
  const found = readFindings(reply, view.state.doc.toString());
  if (!found) return false;
  const items = found.kept.map(({ kind, title, explanation, quote }) => ({ title, kicker: kindWords[kind], detail: explanation, quote, stays: false }));
  open(view, { label: "Findings", placeholder: "Filter findings", none: "No findings", noMatch: "No matching findings", items, dropped: found.dropped });
  return true;
}

export function showChecks(view: EditorView, reply: string): boolean {
  const checks = readChecks(reply, view.state.doc.toString());
  if (!checks) return false;
  const items = checks.map(({ item, status, explanation, quote }) => ({ title: item, kicker: statusWords[status], detail: explanation, quote, stays: true }));
  open(view, { label: "Checks", placeholder: "Filter checks", none: "No items to check", noMatch: "No matching items", items, dropped: 0 });
  return true;
}

/** The notes `depends:` flags. Choosing a changed one proposes its update. */
export function showDepends(view: EditorView, rows: readonly DependsRow[], update: (row: DependsRow) => void): void {
  const items = rows.map((row) => ({
    title: row.id,
    kicker: row.state === "changed" ? "Changed" : "Missing",
    detail: row.state === "changed" ? `Propose an update from ${row.target}` : `${row.target} is not in this folder`,
    quote: "",
    stays: true,
    ...(row.state === "changed" ? { act: () => update(row) } : {}),
  }));
  open(view, { label: "Notes to review", placeholder: "Filter notes", none: "No notes need review", noMatch: "No matching notes", items, dropped: 0 });
}

interface Choice {
  ids: readonly string[];
  pick: (id: string) => void;
  /** What the list is called and what it says when empty. */
  words: ChoiceWords;
}

export interface ChoiceWords {
  placeholder: string;
  label: string;
  none: string;
  noMatch: string;
}

const setChoice = StateEffect.define<Choice | null>();

const choiceField = StateField.define<Choice | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(setChoice)) return effect.value;
    return value;
  },
  provide: (field) => showPanel.from(field, (open) => (open ? choicePanel(open.words) : null)),
});

const panels = new Map<ChoiceWords, (view: EditorView) => Panel>();

/** One panel maker for each set of words, so a list of templates opened over a list of notes is drawn again. */
function choicePanel(words: ChoiceWords): (view: EditorView) => Panel {
  const made = panels.get(words) ?? ((view: EditorView) => createChoice(view, words));
  panels.set(words, made);
  return made;
}

function createChoice(view: EditorView, words: ChoiceWords): Panel {
  const close = () => {
    view.dispatch({ effects: setChoice.of(null) });
    view.focus();
  };
  return jumpListPanel<JumpRow>(view, {
    ...words,
    rows: (state) => (state.field(choiceField)?.ids ?? []).map((text) => ({ text })),
    jump: ({ text }) => {
      const choice = view.state.field(choiceField);
      close();
      choice?.pick(text);
    },
    close,
  });
}

/** Asks which of `ids`, in a list above the note, with the caret in the list's filter. */
export function chooseFrom(view: EditorView, ids: readonly string[], words: ChoiceWords, pick: (id: string) => void): void {
  view.dispatch({ effects: setChoice.of({ ids, pick, words }) });
  getPanel(view, choicePanel(words))?.dom.querySelector("input")?.focus();
}

const noteWords: ChoiceWords = { placeholder: "Choose a note to check against", label: "Notes", none: "No other notes", noMatch: "No matching notes" };

/** Asks which note. */
export function chooseNote(view: EditorView, ids: readonly string[], pick: (id: string) => void): void {
  chooseFrom(view, ids, noteWords, pick);
}

export const reviewInNote = [reviewField, choiceField];
