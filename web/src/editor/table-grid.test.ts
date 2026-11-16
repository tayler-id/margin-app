// @vitest-environment happy-dom
import { cursorCharLeft, cursorCharRight, history, selectCharRight } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, expect, test } from "vitest";
import { findInNote } from "./find";
import { hiddenSyntax } from "./live";
import { editorLanguage } from "./syntax";
import { cellEdge, pipeTyped, tableAtoms } from "./table-grid";
import { tableRowsAt } from "./tables";
import { withoutMarks } from "./without-marks";

// M33.2: with Edit Without Marks on, a pipe table draws as a grid. Everything of the table outside a
// cell's text is one atom, so the caret stands only in cells and one press goes from the end of one
// cell to the start of the next, and a typed pipe is written as \| so it stays in its cell.

afterEach(() => {
  document.body.innerHTML = "";
});

const note = "| a | b |\n| --- | --- |\n| c |  |\nafter";

function parsed(text: string, at = 0) {
  const state = EditorState.create({ doc: text, selection: EditorSelection.single(at), extensions: [editorLanguage("all")] });
  ensureSyntaxTree(state, text.length, 5000);
  return state;
}

function view(text: string, at: number): EditorView {
  const editor = new EditorView({ state: EditorState.create({ doc: text, selection: { anchor: at }, extensions: [history(), editorLanguage("all"), findInNote, hiddenSyntax, withoutMarks] }), parent: document.body });
  ensureSyntaxTree(editor.state, text.length, 5000);
  editor.dispatch({});
  return editor;
}

test("a table's atoms are everything outside its cells, with the line breaks before and after it", () => {
  const state = parsed(`before\n${note}`);
  const table = tableRowsAt(state, 7);
  if (!table) throw new Error("no table");
  const text = state.doc.toString();
  expect(tableAtoms(state, table).map(({ from, to }) => text.slice(from, to))).toEqual(["\n| ", " | ", " |\n| --- | --- |\n| ", " | ", " |\n"]);
});

test("a pipe typed in a cell is written as \\| and the caret goes after it, and one typed outside a table is left alone", () => {
  const state = parsed(note);
  expect(pipeTyped(state, 27, 27, "|")).toEqual({ changes: { from: 27, to: 27, insert: "\\|" }, selection: { anchor: 29 }, userEvent: "input.type" });
  expect(pipeTyped(state, 27, 27, "x")).toBeNull();
  expect(pipeTyped(state, 36, 36, "|")).toBeNull();
  expect(pipeTyped(state, 15, 15, "|")).toBeNull();
});

test("a pipe typed after a lone backslash escapes the backslash too, so the cell keeps both and the row its columns (issue #4)", () => {
  const text = "| a\\ | b |\n| --- | --- |\nafter";
  const state = parsed(text);
  const at = text.indexOf("\\") + 1;
  expect(pipeTyped(state, at, at, "|")).toEqual({ changes: { from: at, to: at, insert: "\\\\|" }, selection: { anchor: at + 3 }, userEvent: "input.type" });
  const escaped = "| a\\\\ | b |\n| --- | --- |\nafter";
  const after = escaped.indexOf("\\\\") + 2;
  expect(pipeTyped(parsed(escaped), after, after, "|")).toEqual({ changes: { from: after, to: after, insert: "\\|" }, selection: { anchor: after + 2 }, userEvent: "input.type" });
});

test("one press goes from the end of a cell to the start of the next, over the line of dashes too", () => {
  const editor = view(note, 3);
  cursorCharRight(editor);
  expect(editor.state.selection.main.head).toBe(6);
  editor.dispatch({ selection: { anchor: 7 } });
  cursorCharRight(editor);
  expect(editor.state.selection.main.head).toBe(26);
  cursorCharLeft(editor);
  expect(editor.state.selection.main.head).toBe(7);
});

test("a caret put on the line of dashes goes on the way it was going: down to the first body row, up to the header", () => {
  const editor = view(note, 2);
  editor.dispatch({ selection: { anchor: 15 } });
  expect(editor.state.selection.main.head).toBe(26);
  editor.dispatch({ selection: { anchor: 15 } });
  expect(editor.state.selection.main.head).toBe(7);
});

test("a selection grown with Shift and an arrow steps over a pipe as the caret does", () => {
  const editor = view(note, 3);
  selectCharRight(editor);
  expect([editor.state.selection.main.anchor, editor.state.selection.main.head]).toEqual([3, 6]);
});

test("Backspace at a cell's start and Delete at its end do nothing, so no two cells merge", () => {
  const editor = view(note, 6);
  expect(cellEdge(false)(editor)).toBe(true);
  editor.dispatch({ selection: { anchor: 3 } });
  expect(cellEdge(true)(editor)).toBe(true);
  editor.dispatch({ selection: { anchor: 30 } });
  expect([cellEdge(false)(editor), cellEdge(true)(editor)]).toEqual([true, true]);
  expect(editor.state.doc.toString()).toBe(note);
  editor.dispatch({ selection: { anchor: 2 } });
  expect([cellEdge(false)(editor), cellEdge(true)(editor)]).toEqual([true, false]);
  editor.dispatch({ selection: { anchor: 37 } });
  expect(cellEdge(false)(editor)).toBe(false);
});
