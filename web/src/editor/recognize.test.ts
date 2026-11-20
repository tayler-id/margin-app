import { markdown } from "@codemirror/lang-markdown";
import { EditorSelection, EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { recognizeTarget } from "./recognize";

// M41.6: which file Recognize Text reads, from the image or the PDF link at the caret.

const at = (doc: string, caret: number) => recognizeTarget(EditorState.create({ doc, extensions: markdown(), selection: EditorSelection.cursor(caret) }));

test("the image the caret is in names its path as written", () => {
  const doc = "Before.\n![Scan of the pier](attachments/Pier%20scan.png \"The north pier\")\nAfter.\n";
  expect(at(doc, doc.indexOf("Scan"))).toEqual({ path: "attachments/Pier%20scan.png", at: doc.indexOf("Scan") });
  const angled = "![Scan](<attachments/Pier scan.png>)\n";
  expect(at(angled, 3)).toEqual({ path: "attachments/Pier scan.png", at: 3 });
});

test("a link to a PDF on the caret's line names its path, and an image wins over it", () => {
  const doc = "See [the tide table](Tides/Table.PDF) for the times.\n";
  expect(at(doc, doc.indexOf("times"))).toEqual({ path: "Tides/Table.PDF", at: doc.indexOf("times") });
  const both = "[Tides](Tides.pdf) and ![Map](map.png)\n";
  expect(at(both, 2)).toEqual({ path: "map.png", at: 2 });
});

test("a line with no image or PDF, a link to a web page, or a remote image names nothing", () => {
  expect(at("Plain words.\n", 3)).toBeNull();
  expect(at("Read [the docs](https://example.com/guide).\n", 3)).toBeNull();
  expect(at("![Logo](https://example.com/logo.png)\n", 3)).toBeNull();
  expect(at("[Notes](Other.md)\n", 3)).toBeNull();
});
