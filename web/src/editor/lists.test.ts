import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { expect, test } from "vitest";
import { indentListItems, outdentListItems } from "./lists";
import { tab } from "./tab";
import { editorLanguage } from "./syntax";

/** Runs `command` on `before`, with the caret at `|`, and returns the text with `|` at the caret. */
function run(command: Command, before: string): string {
  const at = before.indexOf("|");
  const state = EditorState.create({ doc: before.replace("|", ""), selection: EditorSelection.cursor(at), extensions: [editorLanguage("all")] });
  let after = state;
  const handled = command({ state, dispatch: (tr: Transaction) => (after = tr.state) } as unknown as EditorView);
  if (!handled) throw new Error("the command passed the key on");
  const head = after.selection.main.head;
  return after.doc.sliceString(0, head) + "|" + after.doc.sliceString(head);
}

test("Tab and Shift-Tab find the item above across the quote marks between items", () => {
  expect(run(indentListItems, "> - a\n> - b|")).toBe("> - a\n>   - b|");
  expect(run(indentListItems, "> 1. a\n>    1. b\n> 2. c|")).toBe("> 1. a\n>    1. b\n>    2. c|");
  expect(run(outdentListItems, "> 1. a\n>    1. b|\n> 2. c")).toBe("> 1. a\n> 2. b|\n> 3. c");
});

test("Tab inside a fenced code block in a list item types a tab", () => {
  expect(run(tab, "- a\n- b\n\n  ```\n  x|\n  ```")).toBe("- a\n- b\n\n  ```\n  x\t|\n  ```");
});
