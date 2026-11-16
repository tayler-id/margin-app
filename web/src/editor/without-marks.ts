import { syntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState, type Extension, Facet, findClusterBreak, Prec, type Text } from "@codemirror/state";
import { EditorState as State } from "@codemirror/state";
import { type EditorView, keymap } from "@codemirror/view";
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

/** The stretch at a line's start that its leading marks and the spaces after them take, or undefined. */
export function leadingRun(marks: readonly Mark[], doc: Text, lineNumber: number): { from: number; to: number } | undefined {
  const line = doc.line(lineNumber);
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

export function deleteBackward(view: EditorView): boolean {
  const { state } = view;
  const { main } = state.selection;
  if (state.selection.ranges.length !== 1 || !main.empty) return false;
  const line = state.doc.lineAt(main.head);
  const marks = lineMarks(state, line.number);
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
  view.dispatch({ changes: { from, to: at }, userEvent: "delete.backward", scrollIntoView: true });
  return true;
}

export function deleteForward(view: EditorView): boolean {
  const { state } = view;
  const { main } = state.selection;
  if (state.selection.ranges.length !== 1 || !main.empty) return false;
  const line = state.doc.lineAt(main.head);
  const marks = lineMarks(state, line.number);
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

// M33.2: tables draw as a grid with it on.
export const withoutMarks: Extension = [marksEverywhere.of(true), toText, Prec.high(keymap.of([{ key: "Backspace", run: deleteBackward }, { key: "Delete", run: deleteForward }])), tableGrid];
