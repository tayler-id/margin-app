import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { headingsOf } from "./outline";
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
