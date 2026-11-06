import { EditorSelection, type EditorState, StateEffect, StateField } from "@codemirror/state";
import { EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import { type JumpRow, jumpListPanel } from "../editor/list-panel";
import { type Finding, locate, readFindings } from "./findings";

interface Review {
  kept: readonly Finding[];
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

const setReview = StateEffect.define<Review | null>();

const reviewField = StateField.define<Review | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(setReview)) return effect.value;
    return value;
  },
  provide: (field) => showPanel.from(field, (open) => (open ? createReview : null)),
});

interface FindingRow extends JumpRow {
  from: number;
  to: number;
}

function rowsOf(state: EditorState): FindingRow[] {
  const doc = state.doc.toString();
  return (state.field(reviewField)?.kept ?? []).flatMap((finding) => {
    const place = locate(doc, finding.quote);
    return place ? [{ text: finding.title, kicker: kindWords[finding.kind], detail: finding.explanation, ...place }] : [];
  });
}

function closeReview(view: EditorView): void {
  view.dispatch({ effects: setReview.of(null) });
  view.focus();
}

function createReview(view: EditorView): Panel {
  return jumpListPanel<FindingRow>(view, {
    placeholder: "Filter findings",
    label: "Findings",
    rows: rowsOf,
    none: "No findings",
    noMatch: "No matching findings",
    note: () => {
      const dropped = view.state.field(reviewField)?.dropped ?? 0;
      if (dropped === 0) return "";
      return dropped === 1 ? "1 finding dropped, since its quote is not in the note" : `${dropped} findings dropped, since their quotes are not in the note`;
    },
    jump: ({ from, to }) => {
      view.dispatch({ selection: EditorSelection.range(from, to), effects: [setReview.of(null), EditorView.scrollIntoView(from, { y: "center" })] });
      view.focus();
    },
    close: () => closeReview(view),
  });
}

/** Opens the list from a reply, with the caret in its filter. False when the reply is not the promised shape. */
export function showFindings(view: EditorView, reply: string): boolean {
  const review = readFindings(reply, view.state.doc.toString());
  if (!review) return false;
  view.dispatch({ effects: setReview.of(review) });
  getPanel(view, createReview)?.dom.querySelector("input")?.focus();
  return true;
}

export const reviewInNote = [reviewField];
