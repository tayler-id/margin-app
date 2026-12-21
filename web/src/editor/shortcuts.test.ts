import { EditorState } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { expect, test } from "vitest";
import { findInNote } from "./find";
import { outlineInNote } from "./outline";
import { editorKeymap, editorShortcuts } from "./shortcuts";

/** A key name with its modifiers in one order, so Shift-Mod-g and Mod-Shift-g read the same. */
function normal(name: string): string {
  const parts = name.split(/-(?!$)/);
  const key = parts.pop() ?? "";
  return [...parts.map((part) => (part === "Cmd" || part === "Meta" ? "Mod" : part)).sort(), key.length === 1 ? key.toLowerCase() : key].join("-");
}

test("every key Margin binds in the editor is a row of the table the shortcut sheet shows", () => {
  const state = EditorState.create({ extensions: [editorKeymap, findInNote, outlineInNote] });
  const bound = state
    .facet(keymap)
    .flat()
    .flatMap((binding) => [binding.key, binding.key && binding.shift ? `Shift-${binding.key}` : undefined].filter((key): key is string => key !== undefined))
    .map(normal);
  const listed = new Set(editorShortcuts.flatMap((row) => (row.key ? [normal(row.key)] : [])));
  expect(bound.filter((key) => !listed.has(key))).toEqual([]);
  expect([...listed].filter((key) => !bound.includes(key))).toEqual([]);
});
