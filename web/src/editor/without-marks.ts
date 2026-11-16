import { syntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState, type Extension, Facet, findClusterBreak, Prec, type Text } from "@codemirror/state";
import { EditorState as State } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { editImageText } from "./image-text";
import { findMatchLines } from "./find";
import { remoteImagesOn } from "./inline-images";
import { hiddenMarks, type Mark, type MarkKind, marksIn } from "./marks";
import { tableGrid } from "./table-grid";

/**
 * M33.1: Edit Without Marks keeps the marks hidden syntax hides away from the caret hidden on the
 * caret's line too. Each hidden mark is one atom the caret steps over in one press. A line's
 * leading marks, a heading's, a list's, a task's or a quote's, with the spaces up to its text, take
 * the line break before them into their atom, so the caret never stands before them, and
 * Backspace at the text's start takes them away. Backspace and Delete otherwise take the visible
 * character beyond a hidden mark. The file keeps every mark.
 */
export const marksEverywhere = Facet.define<boolean, boolean>({ combine: (values) => values.some(Boolean) });

const leading = new Set<MarkKind>(["heading", "bullet", "taskBullet", "number", "task", "quote"]);

/** The line's image, when the line holds an image and nothing else, which is one place for the caret (M33.3). */
function lineImage(marks: readonly Mark[], doc: Text, lineNumber: number): Mark | undefined {
  const line = doc.line(lineNumber);
  const image = marks.find((mark) => mark.line === lineNumber && mark.kind === "image");
  return image && image.from === line.from && image.to === line.to ? image : undefined;
}

/** The stretch at a line's start that its leading marks and the spaces after them take, or undefined. A line that is only an image is all one run. */
export function leadingRun(marks: readonly Mark[], doc: Text, lineNumber: number): { from: number; to: number } | undefined {
  const line = doc.line(lineNumber);
  if (lineImage(marks, doc, lineNumber)) return { from: line.from, to: line.to };
  const startsAt = (at: number) => marks.some((mark) => mark.line === lineNumber && mark.from === at && leading.has(mark.kind));
  let at = line.from;
  let found = false;
  for (;;) {
    const mark = marks.find((one) => one.line === lineNumber && one.from === at && leading.has(one.kind));
    if (mark) {
      at = mark.to;
      found = true;
      continue;
    }
    const space = /^[ \t]*/.exec(doc.sliceString(at, line.to))?.[0].length ?? 0;
    // Spaces count after a leading mark, and before one, as a nested item's indent.
    if (space > 0 && (found || startsAt(at + space))) {
      at += space;
      continue;
    }
    break;
  }
  return found ? { from: line.from, to: at } : undefined;
}

/** The atoms the caret steps over: each hidden mark, and each line's leading run with the line break before it. */
export function atomsOf(marks: readonly Mark[], doc: Text): { from: number; to: number }[] {
  const atoms: { from: number; to: number }[] = [];
  const runs = new Map<number, { from: number; to: number } | undefined>();
  for (const mark of marks) {
    if (!runs.has(mark.line)) {
      const run = leadingRun(marks, doc, mark.line);
      runs.set(mark.line, run);
      if (run) atoms.push({ from: mark.line > 1 ? run.from - 1 : run.from, to: run.to });
    }
    const run = runs.get(mark.line);
    if (!run || mark.from >= run.to) atoms.push({ from: mark.from, to: mark.to });
  }
  return atoms.sort((a, b) => a.from - b.from || a.to - b.to);
}

/** The marks hidden on one line, as the hiding plugin hides them with Edit Without Marks on. */
function lineMarks(state: EditorState, lineNumber: number): Mark[] {
  const line = state.doc.line(lineNumber);
  const marks = marksIn(syntaxTree(state), state.doc, [{ from: line.from, to: line.to }], state.facet(remoteImagesOn));
  return hiddenMarks(marks, state.selection, state.doc, findMatchLines(state), true).filter((mark) => mark.line === lineNumber);
}

/** Takes an image's whole line and one line break, so the lines around it close up (M33.3). */
function deleteImageLine(view: EditorView, line: { from: number; to: number; number: number }, userEvent: string): boolean {
  const { doc } = view.state;
  const changes = line.number > 1 ? { from: line.from - 1, to: line.to } : { from: line.from, to: Math.min(line.to + 1, doc.length) };
  view.dispatch({ changes, userEvent, scrollIntoView: true });
  return true;
}

export function deleteBackward(view: EditorView): boolean {
  const { state } = view;
  const { main } = state.selection;
  if (state.selection.ranges.length !== 1 || !main.empty) return false;
  const line = state.doc.lineAt(main.head);
  const marks = lineMarks(state, line.number);
  if (lineImage(marks, state.doc, line.number)) return deleteImageLine(view, line, "delete.backward");
  const run = leadingRun(marks, state.doc, line.number);
  if (run && main.head === run.to) {
    view.dispatch({ changes: { from: run.from, to: run.to }, userEvent: "delete.backward", scrollIntoView: true });
    return true;
  }
  let at = main.head;
  for (let mark = marks.find((one) => one.to === at); mark && (!run || mark.from >= run.to); mark = marks.find((one) => one.to === at)) at = mark.from;
  if (at === main.head) return false;
  if (at === line.from) {
    if (line.from > 0) view.dispatch({ changes: { from: at - 1, to: at }, userEvent: "delete.backward", scrollIntoView: true });
    return true;
  }
  const from = line.from + findClusterBreak(line.text, at - line.from, false);
  // The last character between a run of opening marks and a run of closing marks takes both runs
  // with it, so no empty pair such as **** stays in the file unseen (issue #3).
  let open = from;
  for (let mark = marks.find((one) => one.to === open); mark && (!run || mark.from >= run.to); mark = marks.find((one) => one.to === open)) open = mark.from;
  const span = open < from ? { from: open, to: main.head } : { from, to: at };
  view.dispatch({ changes: span, userEvent: "delete.backward", scrollIntoView: true });
  return true;
}

export function deleteForward(view: EditorView): boolean {
  const { state } = view;
  const { main } = state.selection;
  if (state.selection.ranges.length !== 1 || !main.empty) return false;
  const line = state.doc.lineAt(main.head);
  const marks = lineMarks(state, line.number);
  if (lineImage(marks, state.doc, line.number)) return deleteImageLine(view, line, "delete.forward");
  let at = main.head;
  for (let mark = marks.find((one) => one.from === at); mark; mark = marks.find((one) => one.from === at)) at = mark.to;
  if (at === main.head || at === line.to) return false;
  const to = line.from + findClusterBreak(line.text, at - line.from, true);
  view.dispatch({ changes: { from: at, to }, userEvent: "delete.forward", scrollIntoView: true });
  return true;
}

/** A caret put before a line's leading marks, as the note's first line or Home can, goes to its text. */
const toText = State.transactionFilter.of((transaction) => {
  if (!transaction.selection || transaction.selection.ranges.length !== 1 || !transaction.selection.main.empty) return transaction;
  const { state } = transaction;
  const head = transaction.selection.main.head;
  const line = state.doc.lineAt(head);
  const run = leadingRun(lineMarks(state, line.number), state.doc, line.number);
  if (!run || head >= run.to) return transaction;
  return [transaction, { selection: EditorSelection.cursor(run.to), sequential: true }];
});

const chosen = Decoration.line({ class: "cm-image-chosen" });

/** The caret's image line, on the chosen surface, never an outline (M33.3). */
function chosenImage(state: EditorState): DecorationSet {
  const { main } = state.selection;
  if (state.selection.ranges.length !== 1 || !main.empty) return Decoration.none;
  const line = state.doc.lineAt(main.head);
  return lineImage(lineMarks(state, line.number), state.doc, line.number) ? Decoration.set([chosen.range(line.from)]) : Decoration.none;
}

const chosenImages = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = chosenImage(view.state);
    }
    update(update: ViewUpdate) {
      if (update.selectionSet || update.docChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) this.decorations = chosenImage(update.state);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/** A double-click on an image puts the caret on it and opens Alt text and caption (M33.3, M24.12). */
const imageSheet = EditorView.domEventHandlers({
  dblclick(event, view) {
    const holder = event.target instanceof Element ? event.target.closest(".cm-image") : null;
    if (!holder) return false;
    view.dispatch({ selection: { anchor: view.state.doc.lineAt(view.posAtDOM(holder)).to } });
    editImageText(view);
    return true;
  },
});

// M33.2: tables draw as a grid with it on.
export const withoutMarks: Extension = [marksEverywhere.of(true), toText, Prec.high(keymap.of([{ key: "Backspace", run: deleteBackward }, { key: "Delete", run: deleteForward }])), tableGrid, chosenImages, imageSheet];
