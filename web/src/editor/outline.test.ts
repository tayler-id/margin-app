import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { countedHeadings, headingsOf, wordRecounts } from "./outline";
import { editorLanguage } from "./syntax";

test("the outline reads ATX and setext headings, strips their marks, and skips empty ones and code", () => {
  const text = "# One #\n\n  ## Two  \n\nThree\n=====\n\nFour\n----\n\n```\n# not a heading\n```\n\n> ### Quoted\n\n#\n\n###### Six ###";
  const state = EditorState.create({ doc: text, extensions: [editorLanguage("all")] });
  expect(headingsOf(state).map(({ level, text: title, end }) => [level, title, text.slice(end - title.length, end)])).toEqual([
    [1, "One", "One"],
    [2, "Two", "Two"],
    [1, "Three", "Three"],
    [2, "Four", "Four"],
    [3, "Quoted", "Quoted"],
    [6, "Six", "Six"],
  ]);
});

// M24.29: each heading's section counted as the footer counts words.
const counted = (text: string) => countedHeadings(EditorState.create({ doc: text, extensions: [editorLanguage("all")] })).map(({ text: title, detail }) => [title, detail ?? null]);

test("each heading counts its section's words, its subsections' with them and its own left out", () => {
  const text = "# Plan\n\nOne two.\n\n## Light\n\nThree four five.\n\n### Shade\n\nSix.\n\n## Empty\n\n## Dark\n\nSeven, eight.\n\nTitle\n=====\n\nnine\n";
  expect(counted(text)).toEqual([
    ["Plan", "12 words"],
    ["Light", "5 words"],
    ["Shade", "1 word"],
    ["Empty", null],
    ["Dark", "2 words"],
    ["Title", "1 word"],
  ]);
  // A heading with no words ends the section above it and has no row of its own.
  expect(counted("# A\n\nx\n\n#\n\ny\n")).toEqual([["A", "1 word"]]);
});

test("an edit recounts only the stretch between two headings that it changed", () => {
  const text = "# Alpha\n\nonly once\n\n## Beta\n\nsecond place\n\n## Gamma\n\nthird\n";
  let state = EditorState.create({ doc: text, extensions: [editorLanguage("all")] });
  countedHeadings(state);
  const warm = wordRecounts.value;
  countedHeadings(state);
  expect(wordRecounts.value - warm).toBe(0);
  state = state.update({ changes: { from: text.indexOf("second"), insert: "a " } }).state;
  const edited = wordRecounts.value;
  expect(countedHeadings(state).map((heading) => heading.detail)).toEqual(["8 words", "3 words", "1 word"]);
  expect(wordRecounts.value - edited).toBe(1);
});
