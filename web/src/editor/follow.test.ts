import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { linkAt } from "./follow";
import { editorLanguage } from "./syntax";

// M7-P3-2: ⌘-click follows what a click in the preview follows.

function at(text: string, word: string) {
  const state = EditorState.create({ doc: text, extensions: [editorLanguage("all")] });
  ensureSyntaxTree(state, text.length, 5000);
  const pos = text.indexOf(word);
  if (pos < 0) throw new Error(`no ${word}`);
  return linkAt(state, pos + 1);
}

test("a linked image follows its link from its alt text or its path, and an image alone follows nothing", () => {
  const badge = "[![badge](img.png)](https://example.com)";
  expect(at(badge, "badge")).toEqual({ type: "openLink", href: "https://example.com" });
  expect(at(badge, "img.png")).toEqual({ type: "openLink", href: "https://example.com" });
  expect(at("![alone](img.png)", "alone")).toBeNull();
});

test("a reference link follows its definition, by its label or its own text, and an undefined one follows nothing", () => {
  expect(at("See [the docs][d].\n\n[d]: https://docs.test\n", "the docs")).toEqual({ type: "openLink", href: "https://docs.test" });
  expect(at("See [docs][].\n\n[The  Docs]: https://docs.test\n[Docs]: https://other.test\n", "docs")).toEqual({ type: "openLink", href: "https://other.test" });
  expect(at("See [the docs][].\n\n[The  Docs]: https://docs.test\n", "the docs")).toEqual({ type: "openLink", href: "https://docs.test" });
  expect(at("See [the docs][nowhere].\n", "the docs")).toBeNull();
});
