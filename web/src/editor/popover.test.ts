import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { barFormats, chosenFormats, defaultBar, popoverPlace } from "./popover";
import { editorLanguage } from "./syntax";

function formats(text: string, from: number, to: number): string[] {
  const state = EditorState.create({ doc: text, selection: EditorSelection.single(from, to), extensions: [editorLanguage("all")] });
  ensureSyntaxTree(state, text.length, 5000);
  const known = ["StrongEmphasis", "Emphasis", "Strikethrough", "InlineCode", "Link"];
  return known.filter((name) => chosenFormats(state).has(name));
}

for (const [text, from, to, expected] of [
  ["a **word** b", 4, 8, ["StrongEmphasis"]],
  ["a **word** b", 2, 10, ["StrongEmphasis"]],
  ["a *word* b", 3, 7, ["Emphasis"]],
  ["a ~~word~~ b", 4, 8, ["Strikethrough"]],
  ["a `word` b", 3, 7, ["InlineCode"]],
  ["a [word](u) b", 3, 7, ["Link"]],
  ["a ***word*** b", 5, 9, ["StrongEmphasis", "Emphasis"]],
  ["a word b", 2, 6, []],
  ["a **word** b", 0, 12, []],
  ["**one** two", 2, 11, []],
] as const) {
  test(`a selection of ${from} to ${to} in ${text} is ${expected.join(" and ") || "plain"}`, () => {
    expect(formats(text, from, to)).toEqual(expected);
  });
}

const frame = { top: 0, bottom: 600, left: 0, right: 500 };
const size = { width: 140, height: 34 };
const box = (top: number, left: number, right: number) => ({ top, bottom: top + 20, left, right });

test("the popover sits 8 px above the selection, centered on it", () => {
  expect(popoverPlace(box(100, 200, 300), box(100, 200, 300), size, frame)).toEqual({ top: 58, left: 180 });
});

test("it goes 8 px below when there is no room above", () => {
  expect(popoverPlace(box(20, 200, 300), box(20, 200, 300), size, frame)).toEqual({ top: 48, left: 180 });
});

test("a selection over two rows centers on the first and drops below the last when it must", () => {
  expect(popoverPlace(box(100, 300, 500), box(140, 0, 100), size, frame)).toEqual({ top: 58, left: 330 });
  expect(popoverPlace(box(20, 300, 500), box(60, 0, 100), size, frame)).toEqual({ top: 88, left: 330 });
});

test("it stays 8 px inside the editor's edges", () => {
  expect(popoverPlace(box(100, 0, 20), box(100, 0, 20), size, frame).left).toBe(8);
  expect(popoverPlace(box(100, 480, 500), box(100, 480, 500), size, frame).left).toBe(352);
});

// M24.601: Settings' Format Bar names the buttons and their order, and native sends their ids.
test("the bar holds the buttons native names, in its order, with each one's glyph, leaving out an id it does not know", () => {
  expect(barFormats(["editor.heading2", "editor.nope", "editor.bold", "editor.fence", "editor.taskItem"]).map((format) => [format.name, format.glyph])).toEqual([
    ["Heading 2", "H2"],
    ["Bold", "B"],
    ["Fenced code block", "{ }"],
    ["Task item", "☐"],
  ]);
  expect(barFormats(defaultBar).map((format) => format.name)).toEqual(["Bold", "Italic", "Strikethrough", "Code", "Link"]);
});
