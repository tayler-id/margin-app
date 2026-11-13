import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { largerThan } from "./grow";
import { editorLanguage } from "./syntax";

// M24.1: Expand Selection takes the next larger thing around the selection, and these are the
// steps from a caret, each as the text it selects.

const note =
  "# Plan\n\nFirst sentence here. Second one, with a comma. Third!\n\n- item one is short\n- item two has **bold words** in it\n\n## Detail\n\n| a | b |\n| - | - |\n| left cell | right cell |\n\n```js\nconst x = 1;\nconst y = 2;\n```\n\n# Other\n\nLast words.\n";
const plan = note.slice(0, note.indexOf("\n\n# Other"));
const detail = plan.slice(plan.indexOf("## Detail"));

function steps(text: string, from: number, to = from): string[] {
  const state = EditorState.create({ doc: text, extensions: [editorLanguage("all")] });
  ensureSyntaxTree(state, text.length, 5000);
  return largerThan(state, from, to).map((step) => text.slice(step.from, step.to));
}
const from = (words: string, offset = 1): string[] => steps(note, note.indexOf(words) + offset);

test("from a caret in prose: the word, its sentence, the paragraph, the section and the note", () => {
  expect(from("sentence")).toEqual(["sentence", "First sentence here.", "First sentence here. Second one, with a comma. Third!", plan, note]);
  // The last sentence ends with the paragraph, and a sentence takes no space after it.
  expect(from("comma").slice(0, 2)).toEqual(["comma", "Second one, with a comma."]);
  expect(from("Third").slice(0, 2)).toEqual(["Third", "Third!"]);
  // A paragraph of one sentence is one step, and the last section ends with the note's last words.
  expect(from("Last")).toEqual(["Last", "Last words.", "# Other\n\nLast words.", note]);
});

test("from a caret in a list: the piece of syntax around the word, the item's text, the item, the list", () => {
  expect(from("bold")).toEqual(["bold", "**bold words**", "item two has **bold words** in it", "- item two has **bold words** in it", "- item one is short\n- item two has **bold words** in it", plan, note]);
});

test("from a caret in a table: the cell, the row, the table, and each section around it", () => {
  expect(from("left")).toEqual(["left", "left cell", "| left cell | right cell |", "| a | b |\n| - | - |\n| left cell | right cell |", detail, plan, note]);
});

test("from a caret in a code block: the word, the line, the code, the block with its fences", () => {
  expect(from("x = 1", 0)).toEqual(["x", "const x = 1;", "const x = 1;\nconst y = 2;", "```js\nconst x = 1;\nconst y = 2;\n```", detail, plan, note]);
});

test("from a selection: only what is larger than it and holds it whole", () => {
  const at = note.indexOf("sentence here");
  // Two words are in no one word, so the sentence is the first step.
  expect(steps(note, at, at + "sentence here".length)[0]).toBe("First sentence here.");
  // A selection across two sentences is in neither, so the paragraph is.
  const across = note.indexOf("here. Second");
  expect(steps(note, across, across + "here. Second".length)[0]).toBe("First sentence here. Second one, with a comma. Third!");
  // Across two blocks the next thing that holds both is the section.
  const blocks = note.indexOf("Third!\n\n- item");
  expect(steps(note, blocks, blocks + "Third!\n\n- item".length)[0]).toBe(plan);
  // The whole note has nothing larger.
  expect(steps(note, 0, note.length)).toEqual([]);
  // A caret between words, on a blank line, takes what is around the line.
  expect(steps(note, note.indexOf("\n\n- item") + 1)[0]).toBe(plan);
});

test("a note with no heading goes from the paragraph to the note, and an empty note has no step", () => {
  expect(steps("One line. Two.\n\nMore.\n", 1)).toEqual(["One", "One line.", "One line. Two.", "One line. Two.\n\nMore.\n"]);
  expect(steps("", 0)).toEqual([]);
});

test("a sentence runs over a line break inside its paragraph, and a line is a step only in code", () => {
  const wrapped = "A sentence that\nwraps over a line. Next one.\n";
  expect(steps(wrapped, wrapped.indexOf("wraps") + 1)).toEqual(["wraps", "A sentence that\nwraps over a line.", "A sentence that\nwraps over a line. Next one.", wrapped]);
});

test("a note the parser has not read still ends at the whole note", () => {
  const state = EditorState.create({ doc: "One two" });
  expect(largerThan(state, 1, 1).map(({ from: start, to: end }) => state.sliceDoc(start, end))).toEqual(["One", "One two"]);
});
