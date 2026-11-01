// @vitest-environment happy-dom
import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import { type Command, EditorView } from "@codemirror/view";
import { expect, test } from "vitest";
import { findInNote } from "./find";
import { linkTarget, setHeading, toggleFence, toggleInline } from "./format";
import { outlineInNote } from "./outline";
import { editorShortcuts } from "./shortcuts";
import { editorLanguage } from "./syntax";

/** Runs `command` on `before`, with carets at each `|`, and returns the text with `|` at each caret. */
function run(command: Command, before: string, readOnly = false): string {
  const parts = before.split("|");
  const carets = parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("").length);
  const state = EditorState.create({
    doc: parts.join(""),
    selection: EditorSelection.create(carets.map((at) => EditorSelection.cursor(at))),
    extensions: [editorLanguage("all"), EditorState.allowMultipleSelections.of(true), EditorState.readOnly.of(readOnly)],
  });
  let after = state;
  command({ state, dispatch: (tr: Transaction) => (after = tr.state) } as unknown as EditorView);
  let text = after.doc.toString();
  for (const range of [...after.selection.ranges].reverse()) text = text.slice(0, range.head) + "|" + text.slice(range.head);
  return text;
}

test("no shortcut changes a read-only note", () => {
  for (const { action, run: command } of editorShortcuts) {
    if (!command) continue;
    for (const text of ["- [ ] milk", "- ", "> "]) {
      const state = EditorState.create({
        doc: text,
        selection: EditorSelection.cursor(text.length),
        extensions: [editorLanguage("all"), EditorState.readOnly.of(true), findInNote, outlineInNote],
      });
      const view = new EditorView({ state, parent: document.body });
      command(view);
      expect(view.state.doc.toString(), `${action} on ${JSON.stringify(text)}`).toBe(text);
      view.destroy();
    }
  }
});

test("⌘B puts a pair of markers at every caret", () => {
  expect(run(toggleInline("**"), "a| and b|")).toBe("a**|** and b**|**");
});

test("a heading on a list line goes after the list mark", () => {
  expect(run(setHeading(2), "- item|")).toBe("- ## item|");
  expect(run(setHeading(0), "- ## item|")).toBe("- item|");
});

test("⌘⇧K in a fence with no closing line takes off the opening line alone", () => {
  expect(run(toggleFence, "```\ncode|")).toBe("code|");
});

test("a link target is one http, https, mailto or www address with no spaces", () => {
  expect(linkTarget("https://example.com/a?b=c#d")).toBe("https://example.com/a?b=c#d");
  expect(linkTarget(" http://example.com\n")).toBe("http://example.com");
  expect(linkTarget("www.example.com")).toBe("https://www.example.com");
  expect(linkTarget("mailto:a@example.com")).toBe("mailto:a@example.com");
  expect(linkTarget("https://example.com and more")).toBeUndefined();
  expect(linkTarget("example.com")).toBeUndefined();
  expect(linkTarget("javascript:alert(1)")).toBeUndefined();
  expect(linkTarget("ftp://example.com")).toBeUndefined();
  expect(linkTarget("")).toBeUndefined();
});
