import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { linkAt } from "./follow";
import { editorLanguage } from "./syntax";
import { titleOf, wikilinkOptions } from "./wikilinks";

test("a note's title is its file name without .md, and its folder the path before it", () => {
  expect(titleOf("Journal/2026/Oct.MD")).toEqual({ title: "Oct", folder: "Journal/2026" });
  expect(titleOf("Groceries.md")).toEqual({ title: "Groceries", folder: "" });
});

test("a title no other note shares links by title, and titles that repeat in any case link by path", () => {
  expect(wikilinkOptions(["Groceries.md", "Home/Plans.md", "Work/Plans.md", "plans.md", "Journal/Oct.md"])).toEqual([
    { label: "Groceries", target: "Groceries" },
    { label: "Plans", detail: "Home", target: "Home/Plans" },
    { label: "Plans", detail: "Work", target: "Work/Plans" },
    { label: "plans", target: "plans" },
    { label: "Oct", detail: "Journal", target: "Oct" },
  ]);
});

function linkIn(text: string, needle: string) {
  const state = EditorState.create({ doc: text, extensions: [editorLanguage("all")] });
  return linkAt(state, text.indexOf(needle));
}

test("⌘-click reads a bare www address as linkify writes it, follows a reference link to its definition, and opens nothing on an image", () => {
  expect(linkIn("see www.example.com/a now", "example")).toEqual({ type: "openLink", href: "http://www.example.com/a" });
  expect(linkIn("[label][ref]\n\n[ref]: https://example.com", "label")).toEqual({ type: "openLink", href: "https://example.com" });
  expect(linkIn("![alt](pic.png)", "alt")).toBeNull();
  expect(linkIn("[[Plans \\| Q4]]", "Plans")).toEqual({ type: "openWikiLink", target: "Plans", create: true });
});
