// @vitest-environment happy-dom
import { cursorCharLeft, cursorCharRight, history, undo } from "@codemirror/commands";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, expect, test } from "vitest";
import { findInNote } from "./find";
import { hiddenSyntax } from "./live";
import { hiddenMarks, marksIn } from "./marks";
import { editorLanguage } from "./syntax";
import { atomsOf, deleteBackward, deleteForward, withoutMarks } from "./without-marks";

// M33.1: Edit Without Marks keeps the marks hidden on the caret's line too. The caret steps over
// each hidden mark in one press, a line's leading mark takes the line break before it so the caret
// never stands before it, and Backspace and Delete take the visible character beyond a mark.

afterEach(() => {
  document.body.innerHTML = "";
});

function parsed(text: string, at = text.length) {
  const state = EditorState.create({ doc: text, selection: EditorSelection.single(at), extensions: [editorLanguage("all")] });
  const tree = ensureSyntaxTree(state, text.length, 5000);
  if (!tree) throw new Error("the parse did not finish");
  return { state, marks: marksIn(tree, state.doc, [{ from: 0, to: text.length }]) };
}

function view(text: string, at: number): EditorView {
  const editor = new EditorView({ state: EditorState.create({ doc: text, selection: { anchor: at }, extensions: [history(), editorLanguage("all"), findInNote, hiddenSyntax, withoutMarks] }), parent: document.body });
  ensureSyntaxTree(editor.state, text.length, 5000);
  editor.dispatch({});
  return editor;
}

test("everywhere, the caret's own line hides its marks too", () => {
  const { state, marks } = parsed("A **bold** word", 5);
  expect(hiddenMarks(marks, state.selection, state.doc).length).toBe(0);
  expect(hiddenMarks(marks, state.selection, state.doc, new Set(), true).map(({ from, to }) => [from, to])).toEqual([[2, 4], [8, 10]]);
  expect(hiddenMarks(marks, state.selection, state.doc, new Set([1]), true)).toEqual([]);
});

test("each hidden mark is one atom, and a line's leading marks, with the spaces up to its text, take the line break before them", () => {
  const { state, marks } = parsed("# Title\ntext **b**\n- item\n> - [ ] task");
  const text = state.doc.toString();
  expect(atomsOf(marks, state.doc).map(({ from, to }) => text.slice(from, to))).toEqual(["# ", "**", "**", "\n- ", "\n> - [ ] "]);
});

test("the caret steps over a hidden mark in one press, and from inside formatted text it types inside", () => {
  const editor = view("A **bold** word", 7);
  cursorCharRight(editor);
  expect(editor.state.selection.main.head).toBe(8);
  editor.dispatch(editor.state.replaceSelection("!"));
  expect(editor.state.doc.toString()).toBe("A **bold!** word");
  cursorCharRight(editor);
  expect(editor.state.selection.main.head).toBe(11);
  cursorCharLeft(editor);
  expect(editor.state.selection.main.head).toBe(9);
});

test("the caret never stands before a line's leading mark, and goes to the line above past it", () => {
  const editor = view("one\n## Two", 7);
  cursorCharLeft(editor);
  expect(editor.state.selection.main.head).toBe(3);
  cursorCharRight(editor);
  expect(editor.state.selection.main.head).toBe(7);
});

test("Backspace and Delete take the visible character beyond a hidden mark, and nothing of the mark", () => {
  const editor = view("A **bold** word", 10);
  expect(deleteBackward(editor)).toBe(true);
  expect(editor.state.doc.toString()).toBe("A **bol** word");
  editor.dispatch({ selection: { anchor: 2 } });
  expect(deleteForward(editor)).toBe(true);
  expect(editor.state.doc.toString()).toBe("A **ol** word");
});

test("Backspace at the start of a heading or a list item takes its mark away, so the line stays one line", () => {
  const editor = view("one\n## Two\n- item", 7);
  expect(deleteBackward(editor)).toBe(true);
  expect([editor.state.doc.toString(), editor.state.selection.main.head]).toEqual(["one\nTwo\n- item", 4]);
  editor.dispatch({ selection: { anchor: 10 } });
  expect(deleteBackward(editor)).toBe(true);
  expect(editor.state.doc.toString()).toBe("one\nTwo\nitem");
});

test("Backspace on the last character inside its marks takes the marks too, so no empty pair stays in the file (issue #3)", () => {
  const editor = view("A **a** word", 7);
  expect(deleteBackward(editor)).toBe(true);
  expect([editor.state.doc.toString(), editor.state.selection.main.head]).toEqual(["A  word", 2]);
  const nested = view("x ***b*** y", 9);
  expect(deleteBackward(nested)).toBe(true);
  expect(nested.state.doc.toString()).toBe("x  y");
  const longer = view("A **ab** word", 8);
  expect(deleteBackward(longer)).toBe(true);
  expect(longer.state.doc.toString()).toBe("A **a** word");
});

test("away from any hidden mark, Backspace and Delete are left to the editor", () => {
  const editor = view("plain words", 5);
  expect([deleteBackward(editor), deleteForward(editor)]).toEqual([false, false]);
});

// M33.3: a line that holds only an image is one place for the caret, on the chosen surface, and
// Backspace or Delete takes the whole line.

const pictured = "before\n![Cat](cat.png)\nafter";

test("a line that holds only an image is one atom with the line break before it, and one with words is not", () => {
  const { state, marks } = parsed(pictured);
  expect(atomsOf(marks, state.doc).map(({ from, to }) => pictured.slice(from, to))).toEqual(["\n![Cat](cat.png)"]);
  const worded = parsed("![Cat](cat.png) a cat");
  expect(atomsOf(worded.marks, worded.state.doc).map(({ from, to }) => "![Cat](cat.png) a cat".slice(from, to))).toEqual(["![Cat](cat.png)"]);
});

test("a caret put at an image line's start goes to its one place, and the image sits on the chosen surface there", () => {
  const editor = view(pictured, 3);
  expect(document.querySelectorAll(".cm-line.cm-image-chosen").length).toBe(0);
  editor.dispatch({ selection: { anchor: 7 } });
  expect(editor.state.selection.main.head).toBe(22);
  expect(document.querySelectorAll(".cm-line.cm-image-chosen").length).toBe(1);
});

test("Backspace or Delete on an image's line takes the line and its line break, as one undo step", () => {
  const editor = view(pictured, 22);
  expect(deleteBackward(editor)).toBe(true);
  expect([editor.state.doc.toString(), editor.state.selection.main.head]).toEqual(["before\nafter", 6]);
  undo(editor);
  expect(editor.state.doc.toString()).toBe(pictured);
  editor.dispatch({ selection: { anchor: 22 } });
  expect(deleteForward(editor)).toBe(true);
  expect(editor.state.doc.toString()).toBe("before\nafter");
  const first = view("![Cat](cat.png)\nafter", 15);
  expect(deleteBackward(first)).toBe(true);
  expect(first.state.doc.toString()).toBe("after");
});
