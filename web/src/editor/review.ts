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
  /** Whether AI is on. With it off Review sends nothing and offers nothing that would. */
  ai(): boolean;
  /** Asks a model about the selected SQL and a finding in it, and calls `done` with its whole answer (M23.7). */
  explain(view: EditorView, finding: string, done: (reply: string) => void): void;
  /** Asks a model to rewrite the selected SQL so a finding no longer holds, as a proposal over it. */
  propose(view: EditorView, finding: string): void;
}

let host: ReviewHost | undefined;

export function connectReview(to: ReviewHost): void {
  host = to;
}

/** The list is open, with its rows' explanations shown or not, and what a model said of the findings it was asked about. */
interface Reviewing {
  explaining: boolean;
  /** By the finding's rule and place. An edit moves the places, so it empties this. */
  answers: ReadonlyMap<string, string>;
}

const keyOf = ({ finding }: ReviewRow): string => `${finding.rule}@${finding.span.from}`;
const noAnswers: ReadonlyMap<string, string> = new Map();
/** What a model is told of a finding: its title, and its rule's own words. */
const told = ({ finding }: ReviewRow): string => `${finding.title}. ${finding.explanation}`;

const setReview = StateEffect.define<Reviewing | null>();

const reviewField = StateField.define<Reviewing | null>({
  create: () => null,
  update(value, transaction) {
    let next = value && transaction.docChanged && value.answers.size > 0 ? { ...value, answers: noAnswers } : value;
    for (const effect of transaction.effects) if (effect.is(setReview)) next = effect.value;
    return next;
  },
  provide: (field) => showPanel.from(field, (open) => (open ? createList : null)),
});

type Row = JumpRow & ReviewRow;

/** A rule's explanation and its example, as the chosen row shows them under itself, and under them what a model said, marked as its. */
function explained({ finding }: ReviewRow, answer: string | undefined): Node {
  const box = document.createElement("div");
  box.className = "cm-review-explain";
  const words = document.createElement("p");
  words.textContent = finding.explanation;
  const example = document.createElement("pre");
  example.textContent = reviewExamples[finding.rule].text;
  box.append(words, example);
  if (answer !== undefined) {
    const said = document.createElement("div");
    said.className = "cm-review-ai";
    const kicker = document.createElement("div");
    kicker.className = "cm-list-kicker";
    kicker.textContent = "AI";
    const text = document.createElement("p");
    text.textContent = answer;
    said.append(kicker, text);
    box.append(said);
  }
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
  const { explaining = false, answers = noAnswers } = state.field(reviewField) ?? {};
  return reviewRows(note, reviewedOf(state).findings).map((row) => {
    const parts = [...(row.finding.fix ? [() => fixShown(note, row)] : []), ...(explaining ? [() => explained(row, answers.get(keyOf(row)))] : [])];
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
        run: (row) => {
          const { explaining = false, answers = noAnswers } = view.state.field(reviewField) ?? {};
          view.dispatch({ effects: setReview.of({ explaining: !explaining, answers }) });
          // With AI on, opening it asks a model about this finding, once. The statement is selected, since that is what goes.
          // A read-only note has no AI anywhere in Margin, so it has none here.
          const statement = statementOf(reviewedOf(view.state).model, row.finding);
          if (explaining || !host?.ai() || view.state.readOnly || !statement || answers.has(keyOf(row))) return;
          // The run's box hangs under the statement, with its Stop and with Claude's question, so the statement comes into view.
          view.dispatch({ selection: EditorSelection.range(statement.span.from, statement.span.to), effects: EditorView.scrollIntoView(statement.span.to, { y: "center" }) });
          const asked = view.state.doc;
          host.explain(view, told(row), (reply) => {
            const said = reply.trim();
            const now = view.state.field(reviewField);
            // The answer is about the statement as it was sent, and its row is found by where the finding was.
            const moved = view.state.doc !== asked;
            if (said === "") host?.notice("The model gave no answer.");
            else if (moved) host?.notice("The note changed meanwhile, so the answer was left out. Run Explain again.");
            if (said === "" || moved || !now) return;
            view.dispatch({ effects: setReview.of({ ...now, answers: new Map([...now.answers, [keyOf(row), said]]) }) });
            // The rule's words and example can fill the list, and the answer comes after them.
            view.dom.querySelector(".cm-review-ai")?.scrollIntoView({ block: "nearest" });
          });
        },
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
        offered: ({ finding }) => finding.fix !== undefined && !view.state.readOnly,
        // One transaction, so one \u2318Z takes the whole fix back.
        run: ({ finding }) => view.dispatch({ changes: (finding.fix ?? []).map(({ from, to, insert }) => ({ from, to, insert })), userEvent: "input.review" }),
      },
      {
        label: "Dismiss",
        keys: "\u2318D",
        pressed: (event) => event.key.toLowerCase() === "d" && event.metaKey && !event.altKey && !event.shiftKey,
        // A finding in a plan is in no statement, and a SQL comment has no place in json.
        offered: ({ finding }) => !view.state.readOnly && statementOf(reviewedOf(view.state).model, finding) !== undefined,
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
      {
        label: "Propose Fix",
        keys: "⇧⌘↩",
        pressed: (event) => event.key === "Enter" && event.metaKey && event.shiftKey && !event.altKey,
        // A model rewrites a statement, so there must be one, and AI must be on.
        offered: ({ finding }) => (host?.ai() ?? false) && !view.state.readOnly && statementOf(reviewedOf(view.state).model, finding) !== undefined,
        run: (row) => {
          const statement = statementOf(reviewedOf(view.state).model, row.finding);
          if (!statement || !host) return;
          // The proposal is M25's, over the statement in the note, so the list gives way to it.
          view.dispatch({ selection: EditorSelection.range(statement.span.from, statement.span.to), effects: [setReview.of(null), EditorView.scrollIntoView(statement.span.from, { y: "center" })] });
          view.focus();
          host.propose(view, told(row));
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
  view.dispatch({ effects: setReview.of(open ? null : { explaining: false, answers: noAnswers }) });
  if (open) view.focus();
  else getPanel(view, createList)?.dom.querySelector("input")?.focus();
  return true;
};
