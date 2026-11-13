import { EditorSelection, type EditorState, StateEffect, StateField } from "@codemirror/state";
import { type Command, EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { NamingConvention } from "../schema/config";
import { dismissEdit, fixPreview, statementOf } from "../schema/review/dismiss";
import { reviewExamples } from "../schema/review/examples";
import { reviewedNote, type Reviewed } from "../schema/review/index";
import { reviewRows, type ReviewRow } from "../schema/review/rows";
import { type JumpRow, jumpListPanel } from "./list-panel";
import { schemaFallback } from "./schema";

/** What the page gives Review: the names the folder's file states, the clipboard, a line for the user, and a question over the panel. */
export interface ReviewHost {
  naming(): Partial<NamingConvention>;
  copy(text: string): void;
  notice(text: string): void;
  /** Asks, and calls `answer` with what was typed. Either way it calls `back` once the question is gone. */
  ask(question: string, answer: (text: string) => void, back: () => void): void;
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

/** A finding's fix as the lines it touches, before and after it is made (M23.6). */
function fixShown(note: string, { finding }: ReviewRow): Node {
  const box = document.createElement("div");
  box.className = "cm-review-fix";
  const { before, after } = fixPreview(note, finding.fix ?? []);
  for (const [word, text, name] of [
    ["Before", before, "cm-review-before"],
    ["After", after, "cm-review-after"],
  ] as const) {
    const kicker = document.createElement("div");
    kicker.className = "cm-list-kicker";
    kicker.textContent = word;
    const lines = document.createElement("pre");
    lines.className = name;
    lines.textContent = text;
    box.append(kicker, lines);
  }
  return box;
}

/** The note as Review reads it. The list asks for its rows and for its last line at each drawing, and both come from one reading. */
let read: { state: EditorState; naming: Partial<NamingConvention>; reviewed: Reviewed } | undefined;
function reviewedOf(state: EditorState): Reviewed {
  // The folder's naming can change under a note that does not, and the page holds a new object when it does.
  const naming = host?.naming() ?? {};
  if (read?.state.doc !== state.doc || read.naming !== naming) read = { state, naming, reviewed: reviewedNote(state.doc.toString(), schemaFallback(state), naming) };
  return read.reviewed;
}

/** The note's findings as the list's rows. They are found again from the text each time, so the list follows every edit. */
function rowsOf(state: EditorState): Row[] {
  const note = state.doc.toString();
  const explaining = state.field(reviewField)?.explaining ?? false;
  return reviewRows(note, reviewedOf(state).findings).map((row) => {
    const parts = [...(row.finding.fix ? [() => fixShown(note, row)] : []), ...(explaining ? [() => explained(row)] : [])];
    if (parts.length === 0) return row;
    return {
      ...row,
      below: () => {
        const box = document.createElement("div");
        box.className = "cm-review-below";
        box.append(...parts.map((part) => part()));
        return box;
      },
    };
  });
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
    // A finding a comment dismisses is not shown, and the list says that there is one.
    note: (state) => {
      const { dismissed } = reviewedOf(state);
      return dismissed === 0 ? "" : dismissed === 1 ? "1 finding is dismissed by a comment in this note." : `${dismissed} findings are dismissed by comments in this note.`;
    },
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
      {
        label: "Apply Fix",
        keys: "\u2318\u21a9",
        pressed: (event) => event.key === "Enter" && event.metaKey && !event.altKey && !event.shiftKey,
        offered: ({ finding }) => finding.fix !== undefined,
        // One transaction, so one \u2318Z takes the whole fix back.
        run: ({ finding }) => view.dispatch({ changes: (finding.fix ?? []).map(({ from, to, insert }) => ({ from, to, insert })), userEvent: "input.review" }),
      },
      {
        label: "Dismiss",
        keys: "\u2318D",
        pressed: (event) => event.key.toLowerCase() === "d" && event.metaKey && !event.altKey && !event.shiftKey,
        // A finding in a plan is in no statement, and a SQL comment has no place in json.
        offered: ({ finding }) => statementOf(reviewedOf(view.state).model, finding) !== undefined,
        run: ({ finding }) => {
          const asked = view.state;
          const back = (): void => panel.dom.querySelector("input")?.focus();
          host?.ask(
            "Why is this finding fine here?",
            (reason) => {
              // The note is the one the question was asked about, or the finding may sit elsewhere by now.
              const edit = view.state.doc === asked.doc ? dismissEdit(asked.doc.toString(), reviewedOf(asked).model, finding, reason) : undefined;
              if (edit) view.dispatch({ changes: edit, userEvent: "input.review" });
            },
            back,
          );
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
