import { EditorSelection, EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { focusedBlock } from "./focus";
import { editorLanguage } from "./syntax";

const note = [
  "# Plan", // 0
  "", // 1
  "First paragraph", // 2
  "on two lines.", // 3
  "", // 4
  "- one", // 5
  "- two", // 6
  "  still two", // 7
  "  - nested", // 8
  "- three", // 9
  "", // 10
  "```js", // 11
  "let a = 1;", // 12
  "", // 13
  "let b = 2;", // 14
  "```", // 15
  "", // 16
  "> a quote", // 17
  "> that goes on", // 18
  "", // 19
  "| a | b |", // 20
  "| - | - |", // 21
  "| 1 | 2 |", // 22
  "", // 23
  "Last line", // 24
];

/** The 0-based lines Focus Mode leaves lit with the caret `at` characters into line `line`. */
function lit(line: number, at = 0, lines: readonly string[] = note): number[] {
  const text = lines.join("\n");
  const caret = lines.slice(0, line).reduce((sum, one) => sum + one.length + 1, 0) + at;
  const state = EditorState.create({ doc: text, selection: EditorSelection.cursor(caret), extensions: [editorLanguage("all")] });
  const block = focusedBlock(state);
  const first = state.doc.lineAt(block.from).number - 1;
  const last = state.doc.lineAt(block.to).number - 1;
  // A block is whole lines, so its ends sit on line ends.
  expect([block.from, block.to]).toEqual([state.doc.line(first + 1).from, state.doc.line(last + 1).to]);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

test("the caret's block is its paragraph, heading, list item, code block, quote or table", () => {
  expect(lit(0, 3)).toEqual([0]);
  expect(lit(2, 5)).toEqual([2, 3]);
  expect(lit(3, 4)).toEqual([2, 3]);
  // A list item alone, with what it holds, and not the list around it.
  expect(lit(5, 3)).toEqual([5]);
  expect(lit(6, 4)).toEqual([6, 7, 8]);
  expect(lit(7, 6)).toEqual([6, 7, 8]);
  expect(lit(8, 7)).toEqual([8]);
  expect(lit(9, 4)).toEqual([9]);
  // A blank line inside a code block does not split it.
  expect(lit(12, 2)).toEqual([11, 12, 13, 14, 15]);
  expect(lit(13)).toEqual([11, 12, 13, 14, 15]);
  expect(lit(18, 3)).toEqual([17, 18]);
  expect(lit(21, 2)).toEqual([20, 21, 22]);
  expect(lit(24, 4)).toEqual([24]);
});

test("the caret at either end of a block is in it, and between blocks it lights its own line", () => {
  expect(lit(2, 0)).toEqual([2, 3]);
  expect(lit(3, 13)).toEqual([2, 3]);
  expect(lit(0, 0)).toEqual([0]);
  expect(lit(0, 6)).toEqual([0]);
  expect(lit(24, 9)).toEqual([24]);
  expect(lit(1)).toEqual([1]);
  expect(lit(4)).toEqual([4]);
  expect(lit(23)).toEqual([23]);
});

test("the caret at a list item's start or end is in that item, not in the whole list", () => {
  expect(lit(5, 0)).toEqual([5]);
  expect(lit(5, 5)).toEqual([5]);
  expect(lit(6, 0)).toEqual([6, 7, 8]);
  expect(lit(6, 5)).toEqual([6, 7, 8]);
  expect(lit(7, 11)).toEqual([6, 7, 8]);
  expect(lit(8, 2)).toEqual([8]);
  expect(lit(8, 10)).toEqual([8]);
  expect(lit(9, 7)).toEqual([9]);
  // A blank line between a loose list's items is in neither of them.
  const loose = ["- a", "", "- b", "", "after"];
  expect(lit(0, 1, loose)).toEqual([0]);
  expect(lit(1, 0, loose)).toEqual([1]);
  expect(lit(2, 3, loose)).toEqual([2]);
});
