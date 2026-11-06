import { afterEach, expect, test } from "vitest";
import { formats } from "../editor/popover";
import { editorShortcuts } from "../editor/shortcuts";
import { slashItems } from "../editor/slash";
import { keyLabel, setUserBindings } from "./registry";
import { editorCommands } from "./table";

afterEach(() => setUserBindings({ version: 1, bindings: {} }));

/** The table as `editorShortcuts` held it by hand before M13.1, so the move changes nothing. */
const before: readonly (readonly [string | undefined, string, string, string, boolean?])[] = [
  ["Enter", "↩", "Continue a list or quote", "Lists", false],
  ["Backspace", "⌫", "Remove a list or quote mark", "Lists", false],
  ["Tab", "Tab", "Nest a list item", "Lists"],
  ["Shift-Tab", "⇧Tab", "Unnest a list item", "Lists"],
  ["Mod-b", "⌘B", "Bold", "Format"],
  ["Mod-i", "⌘I", "Italic", "Format"],
  ["Mod-Shift-x", "⇧⌘X", "Strikethrough", "Format"],
  ["Mod-Shift-c", "⇧⌘C", "Inline code", "Format"],
  ["Mod-k", "⌘K", "Link", "Links"],
  ["Mod-Alt-1", "⌥⌘1", "Heading 1", "Blocks"],
  ["Mod-Alt-2", "⌥⌘2", "Heading 2", "Blocks"],
  ["Mod-Alt-3", "⌥⌘3", "Heading 3", "Blocks"],
  ["Mod-Alt-4", "⌥⌘4", "Heading 4", "Blocks"],
  ["Mod-Alt-5", "⌥⌘5", "Heading 5", "Blocks"],
  ["Mod-Alt-6", "⌥⌘6", "Heading 6", "Blocks"],
  ["Mod-Alt-0", "⌥⌘0", "Paragraph", "Blocks"],
  ["Mod-Shift-8", "⇧⌘8", "Bullet list", "Blocks"],
  ["Mod-Shift-7", "⇧⌘7", "Numbered list", "Blocks"],
  ["Mod-Shift-t", "⇧⌘T", "Task item", "Blocks"],
  ["Mod-Shift-l", "⇧⌘L", "Toggle the checkbox", "Blocks"],
  ["Mod-Shift-k", "⇧⌘K", "Fenced code block", "Blocks"],
  ["Mod-f", "⌘F", "Find", "Find"],
  ["Mod-Alt-f", "⌥⌘F", "Find and replace", "Find"],
  ["Mod-g", "⌘G", "Find next", "Find"],
  ["Mod-Shift-g", "⇧⌘G", "Find previous", "Find"],
  ["Mod-e", "⌘E", "Use selection for find", "Find"],
  ["Mod-Shift-o", "⇧⌘O", "Outline", "Find"],
  ["Escape", "Esc", "Close find or outline", "Find", false],
  [undefined, "⌘-click", "Open a link", "Links"],
  [undefined, "[[", "Link to a note", "Links"],
];

test("the editor's keys, labels, order and groups are what the hand-written table held", () => {
  expect(editorShortcuts.map(({ key, keys, action, group, preventDefault }) => (preventDefault === undefined ? [key, keys, action, group] : [key, keys, action, group, preventDefault]))).toEqual(before);
});

test("every row with a key runs something, and only gestures have no key", () => {
  expect(editorShortcuts.filter(({ key, run }) => Boolean(key) !== Boolean(run)).map(({ action }) => action)).toEqual([]);
  expect(editorCommands.filter(({ defaultKeys }) => defaultKeys.length === 0).map(({ title }) => title)).toEqual(["Open a link", "Link to a note"]);
});

test("a row's label reads the registry", () => {
  expect(keyLabel("editor.bold")).toBe("⌘B");
  setUserBindings({ version: 1, bindings: { "editor.bold": [{ key: "j", mods: ["cmd"] }] } });
  expect(keyLabel("editor.bold")).toBe("⌘J");
  setUserBindings({ version: 1, bindings: { "editor.bold": null } });
  expect(keyLabel("editor.bold")).toBeUndefined();
});

test("the slash menu's keycaps follow a rebind and an unbind", () => {
  const row = (title: string) => slashItems.find((item) => item.title === title);
  expect(row("Heading 1")?.keys).toBe("⌥⌘1");
  setUserBindings({ version: 1, bindings: { "editor.heading1": [{ key: "h", mods: ["ctrl", "cmd"] }], "editor.fence": null } });
  expect(row("Heading 1")?.keys).toBe("⌃⌘H");
  expect(row("Code block")?.keys).toBeUndefined();
  expect(row("Quote")?.keys).toBeUndefined();
});

test("the popover's tooltips follow a rebind", () => {
  const bold = formats.find(({ name }) => name === "Bold");
  expect(bold?.keys).toBe("⌘B");
  setUserBindings({ version: 1, bindings: { "editor.bold": [{ key: "j", mods: ["cmd"] }] } });
  expect(bold?.keys).toBe("⌘J");
});
