import { EditorSelection, type EditorState, StateEffect, StateField } from "@codemirror/state";
import { type Command, EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { NamingConvention } from "../schema/config";
import { reviewExamples } from "../schema/review/examples";
import { reviewNote } from "../schema/review/index";
import { reviewRows, type ReviewRow } from "../schema/review/rows";
import { type JumpRow, jumpListPanel } from "./list-panel";
import { schemaFallback } from "./schema";

/** What the page gives Review: the names the folder's file states, the clipboard, and a line for the user. */
export interface ReviewHost {
  naming(): Partial<NamingConvention>;
  copy(text: string): void;
  notice(text: string): void;
}

let host: ReviewHost | undefined;

export function connectReview(to: ReviewHost): void {
  host = to;
}

/** The list is open, with its rows' explanations shown or not. */
interface Reviewing {
  explaining: boolean;
}

const setReview = StateEffect.define<Reviewing | null>();

const reviewField = StateField.define<Reviewing | null>({
  create: () => null,
  update(value, transaction) {
    let next = value;
    for (const effect of transaction.effects) if (effect.is(setReview)) next = effect.value;
    return next;
  },
  provide: (field) => showPanel.from(field, (open) => (open ? createList : null)),
});

type Row = JumpRow & ReviewRow;

/** A rule's explanation and its example, as the chosen row shows them under itself. */
function explained({ finding }: ReviewRow): Node {
  const box = document.createElement("div");
  box.className = "cm-review-explain";
  const words = document.createElement("p");
  words.textContent = finding.explanation;
  const example = document.createElement("pre");
  example.textContent = reviewExamples[finding.rule].text;
  box.append(words, example);
  return box;
}

/** The note's findings as the list's rows. They are found again from the text each time, so the list follows every edit. */
function rowsOf(state: EditorState): Row[] {
  const note = state.doc.toString();
  const explaining = state.field(reviewField)?.explaining ?? false;
  return reviewRows(note, reviewNote(note, schemaFallback(state), host?.naming() ?? {})).map((row) => (explaining ? { ...row, below: () => explained(row) } : row));
}

function createList(view: EditorView): Panel {
  const close = (): void => {
    view.dispatch({ effects: setReview.of(null) });
    view.focus();
  };
  const panel = jumpListPanel<Row>(view, {
    placeholder: "Filter findings",
    label: "Review",
    rows: rowsOf,
    none: "Review found nothing to raise in this note.",
    noMatch: "No matching findings",
    jump: ({ finding: { span } }) => {
      view.dispatch({ selection: EditorSelection.range(span.from, span.to), effects: [setReview.of(null), EditorView.scrollIntoView(span.from, { y: "center" })] });
      view.focus();
    },
    close,
    stale: (update) => update.startState.field(reviewField) !== update.state.field(reviewField),
    actions: [
      {
        label: "Explain",
        keys: "⌥↩",
        pressed: (event) => event.key === "Enter" && event.altKey && !event.metaKey && !event.ctrlKey,
        offered: () => true,
        run: () => view.dispatch({ effects: setReview.of({ explaining: !(view.state.field(reviewField)?.explaining ?? false) }) }),
      },
      {
        label: "Copy Check",
        keys: "⇧⌘C",
        pressed: (event) => event.key.toLowerCase() === "c" && event.metaKey && event.shiftKey && !event.altKey,
        offered: ({ finding }) => finding.check !== undefined,
        run: ({ finding }) => {
          if (finding.check === undefined || !host) return;
          host.copy(finding.check);
          host.notice("Copied the check query.");
        },
      },
    ],
  });
  // A finding takes two lines, so this list is given room for more of them than a list of headings.
  panel.dom.classList.add("cm-review");
  return panel;
}

export const review = [reviewField];

/** Review (M23.5): opens the list of what the review rules find in this note, or closes it when it is open. */
export const reviewSchemaNote: Command = (view) => {
  const open = view.state.field(reviewField, false);
  if (open === undefined) return false;
  view.dispatch({ effects: setReview.of(open ? null : { explaining: false }) });
  if (open) view.focus();
  else getPanel(view, createList)?.dom.querySelector("input")?.focus();
  return true;
};
