import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { completionAt } from "./complete";
import { editorLanguage } from "./syntax";

// M41.11: where Complete as I Type may ask, and what it reads there.

function at(doc: string, after: string) {
  const caret = doc.indexOf(after) + after.length;
  const state = EditorState.create({ doc, selection: EditorSelection.cursor(caret), extensions: [editorLanguage("all")] });
  ensureSyntaxTree(state, doc.length, 5000);
  return completionAt(state);
}

test("the end of a paragraph reads the paragraph and the heading above it", () => {
  expect(at("# Pier\n\nThe pier runs forty\n\nAfter.\n", "forty")).toEqual({ at: 27, text: "The pier runs forty", heading: "Pier" });
  expect(at("# Pier\n\n## Lamps\n\nCheck the lamps\nat dusk and dawn", "dawn")).toEqual({ at: 50, text: "Check the lamps\nat dusk and dawn", heading: "Lamps" });
  expect(at("No heading here at all", "all")).toEqual({ at: 22, text: "No heading here at all", heading: "" });
});

test("nowhere else", () => {
  expect(at("# Pier\n\nThe pier runs forty and on\n", "forty")).toBeNull();
  expect(at("# Pier\n\nPier fort\n", "fort")).toBeNull();
  expect(at("# Pier runs to the wall\n", "wall")).toBeNull();
  // Each line ends its paragraph here, so only the code block or the table keeps it quiet.
  expect(at("```\nlet pier = forty runs fort\n\n```\n", "runs fort")).toBeNull();
  expect(at("---\ntitle: The pier runs fort\n\nsummary: Lamps\n---\n", "runs fort")).toBeNull();
  expect(at("Pier\n\n    let the pier runs fort\n", "runs fort")).toBeNull();
  expect(at("| Post | Note |\n| --- | --- |\n| North | the pier runs fort\n", "fort")).toBeNull();
  expect(at("---\nai: false\n---\n# Pier\n\nThe pier runs forty\n", "forty")).toBeNull();
  expect(at("# Pier\n\nThe pier runs forty\nand more", "forty")).toBeNull();
});
