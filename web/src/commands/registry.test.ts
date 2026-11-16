import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { barFormats, defaultBar } from "../editor/popover";
import { editorShortcuts, hasEditorCommand } from "../editor/shortcuts";
import { slashItems } from "../editor/slash";
import { builtinTemplates } from "../templates/builtin";
import { allCommands, keyLabel, resolvedKeys, setNativeCommands, setTemplateNames, setUserBindings, templateOf } from "./registry";
import { resolveKeys } from "./keys";
import { tableCommands } from "../editor/table-commands";
import { calcCommands, databaseCommands, editorCommands, noteCommands, structureCommands, tableCommandSpecs } from "./table";

afterEach(() => {
  setNativeCommands([]);
  setUserBindings({ version: 1, bindings: {} });
  setTemplateNames(builtinTemplates.map(({ name }) => name));
});

const templateRows = () => allCommands().filter(({ group }) => group === "Templates").map(({ id, title, place, owner, defaultKeys }) => [id, title, place, owner, defaultKeys.length]);

test("each built-in template is a command that starts a new note from it", () => {
  expect(templateRows()).toEqual([
    ["template.new.Meeting notes", "New Meeting notes", "editor", "web", 0],
    ["template.new.Spec", "New Spec", "editor", "web", 0],
    ["template.new.Research", "New Research", "editor", "web", 0],
    ["template.new.Journal", "New Journal", "editor", "web", 0],
    ["template.new.Article", "New Article", "editor", "web", 0],
    ["template.new.Schema", "New Schema", "editor", "web", 0],
    ["template.new.Data dictionary", "New Data dictionary", "editor", "web", 0],
    ["template.new.Migration plan", "New Migration plan", "editor", "web", 0],
    ["template.new.Decision record", "New Decision record", "editor", "web", 0],
  ]);
  expect(allCommands().find(({ id }) => id === "note.newFromTemplate")).toEqual({ id: "note.newFromTemplate", title: "New Note from Template…", place: "editor", owner: "web", group: "Note", defaultKeys: [] });
});

test("Export Section… is an editor command in the Blocks group, with no keys of its own (M24.321)", () => {
  expect(allCommands().find(({ id }) => id === "editor.exportSection")).toEqual({ id: "editor.exportSection", title: "Export Section…", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] });
});

test("the templates the page holds set the commands, and a command's template is read back from its id", () => {
  setTemplateNames(["Spec", "Retro"]);
  expect(templateRows()).toEqual([
    ["template.new.Spec", "New Spec", "editor", "web", 0],
    ["template.new.Retro", "New Retro", "editor", "web", 0],
  ]);
  expect(templateOf("template.new.Retro")).toBe("Retro");
  expect(templateOf("template.new.Meeting notes")).toBeUndefined();
  expect(templateOf("note.properties")).toBeUndefined();
  // Thirteen other characters and then a template's name is not that template's command.
  expect(templateOf("0123456789abcSpec")).toBeUndefined();
});

test("the page can run a template's command and New Note from Template, and no command for a template it does not hold", () => {
  setTemplateNames(["Spec", "Retro"]);
  expect(["template.new.Retro", "note.newFromTemplate", "template.new.Journal", "template.new."].map(hasEditorCommand)).toEqual([true, true, false, false]);
});

/** The table as `editorShortcuts` held it by hand before M13.1, so the move changes nothing. */
const before: readonly (readonly [string | undefined, string, string, string, boolean?])[] = [
  ["Enter", "↩", "Continue a list or quote", "Lists", false],
  ["Backspace", "⌫", "Remove a list, quote or heading mark", "Lists", false],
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
  ["Mod-Alt-ArrowUp", "⌥⌘↑", "Move section up", "Blocks"],
  ["Mod-Alt-ArrowDown", "⌥⌘↓", "Move section down", "Blocks"],
  ["Ctrl-Mod-Shift-ArrowUp", "⌃⇧⌘↑", "Move block up", "Blocks"],
  ["Ctrl-Mod-Shift-ArrowDown", "⌃⇧⌘↓", "Move block down", "Blocks"],
  ["Mod-Shift-Enter", "⇧⌘↩", "Run SQL block", "Blocks", false],
  ["Mod-f", "⌘F", "Find", "Find"],
  ["Mod-Alt-f", "⌥⌘F", "Find and replace", "Find"],
  ["Mod-g", "⌘G", "Find next", "Find"],
  ["Mod-Shift-g", "⇧⌘G", "Find previous", "Find"],
  ["Mod-e", "⌘E", "Use selection for find", "Find"],
  ["Mod-Alt-r", "⌥⌘R", "Regular expressions in find", "Find"],
  ["Mod-Shift-o", "⇧⌘O", "Outline", "Find"],
  ["Mod-t", "⌘T", "New Tab", "Window"],
  ["Mod-Shift-w", "⇧⌘W", "Close Tab", "Window"],
  ["Mod-Shift-]", "⇧⌘]", "Next Tab", "Window"],
  ["Mod-Shift-[", "⇧⌘[", "Previous Tab", "Window"],
  ["Mod-Alt-[", "⌥⌘[", "Fold section", "View"],
  ["Mod-Alt-]", "⌥⌘]", "Unfold section", "View"],
  ["Escape", "Esc", "Close find or outline", "Find", false],
  ["Mod-Alt-Shift-c", "⌥⇧⌘C", "Copy Answer", "Edit"],
  ["Ctrl-Mod-Shift-ArrowRight", "⌃⇧⌘→", "Expand selection", "Edit"],
  ["Ctrl-Mod-Shift-ArrowLeft", "⌃⇧⌘←", "Shrink selection", "Edit"],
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

test("no default editor chord is one macOS's text system keeps", () => {
  expect(resolveKeys(allCommands(), { version: 1, bindings: {} }).textSystem.map(({ id }) => id)).toEqual([]);
});

test("every command the palette lists with no key runs in the page", () => {
  expect([...noteCommands, ...databaseCommands, ...calcCommands, ...structureCommands].filter(({ id }) => !hasEditorCommand(id)).map(({ id }) => id)).toEqual([]);
});

test("the palette lists M16's commands that have no key", () => {
  const listed = allCommands().filter(({ id }) => id === "editor.unfoldAll" || id === "editor.renameHeading");
  expect(listed.map(({ title, group, defaultKeys }) => [title, group, defaultKeys.length])).toEqual([
    ["Unfold all sections", "View", 0],
    ["Rename heading…", "Blocks", 0],
  ]);
});

test("a row's label reads the registry", () => {
  expect(keyLabel("editor.bold")).toBe("⌘B");
  setUserBindings({ version: 1, bindings: { "editor.bold": [{ key: "j", mods: ["cmd"] }] } });
  expect(keyLabel("editor.bold")).toBe("⌘J");
  setUserBindings({ version: 1, bindings: { "editor.bold": null } });
  expect(keyLabel("editor.bold")).toBeUndefined();
});

test("the bindings reply has the fields native's strict decoder expects", () => {
  const fixture = JSON.parse(readFileSync(join(__dirname, "../../../bridge/fixtures/replies/bindings.json"), "utf8")) as { commands: Record<string, unknown>[]; conflicts: Record<string, unknown>[]; textSystem: Record<string, unknown>[] };
  setNativeCommands([{ id: "search.next", title: "Next", place: "search", group: "Search field", defaultKeys: [{ key: "ArrowDown", mods: [] }], fixed: true }]);
  setUserBindings({ version: 1, bindings: { "editor.italic": [{ key: "b", mods: ["cmd"] }], "editor.link": [{ key: "ArrowLeft", mods: ["cmd"] }] } });
  const reply = resolvedKeys();
  const fields = (row: object | undefined) => Object.keys(row ?? {}).sort();
  expect(fields(reply)).toEqual(["commands", "conflicts", "textSystem"]);
  expect(fields(reply.commands.find(({ id }) => id === "search.next"))).toEqual(fields(fixture.commands[1]));
  expect(fields(reply.commands.find(({ id }) => id === "editor.bold"))).toEqual(fields(fixture.commands[2]));
  expect(fields(reply.conflicts[0])).toEqual(fields(fixture.conflicts[0]));
  expect(fields(reply.textSystem[0])).toEqual(fields(fixture.textSystem[0]));
  expect(reply.commands.map(({ id }) => id)).not.toContain("editor.openLink");
});

test("the bindings reply lists commands in the sheet's group order", () => {
  setNativeCommands([
    { id: "native.terminate", title: "Quit", place: "panel", group: "Margin", defaultKeys: [] },
    { id: "native.newNote", title: "New Note", place: "panel", group: "Note", defaultKeys: [] },
  ]);
  const ids = resolvedKeys().commands.map(({ id }) => id);
  expect(ids[0]).toBe("native.newNote");
  expect(ids.at(-1)).toBe("native.terminate");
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
  const bold = barFormats(defaultBar).find(({ name }) => name === "Bold");
  expect(bold?.keys).toBe("⌘B");
  setUserBindings({ version: 1, bindings: { "editor.bold": [{ key: "j", mods: ["cmd"] }] } });
  expect(bold?.keys).toBe("⌘J");
});

test("each table command is in the table with a title that names the table, and the page can run it", () => {
  expect(tableCommandSpecs.map(({ id }) => id as string)).toEqual(Object.keys(tableCommands));
  expect(tableCommandSpecs.map(({ title }) => title)).toEqual([
    "Add Table Row Above",
    "Add Table Row Below",
    "Delete Table Row",
    "Duplicate Table Row",
    "Move Table Row Up",
    "Move Table Row Down",
    "Add Table Column Before",
    "Add Table Column After",
    "Delete Table Column",
    "Duplicate Table Column",
    "Move Table Column Left",
    "Move Table Column Right",
    "Align Table Column Left",
    "Align Table Column Center",
    "Align Table Column Right",
    "Clear Table Column Alignment",
    "Sort Table by Column, Ascending",
    "Sort Table by Column, Descending",
    "Convert Table to CSV",
    "Convert CSV or TSV to Table",
  ]);
  expect(tableCommandSpecs.every(({ group, place, owner, defaultKeys }) => group === "Tables" && place === "editor" && owner === "web" && defaultKeys.length === 0)).toBe(true);
  expect(tableCommandSpecs.map(({ id }) => hasEditorCommand(id))).toEqual(Array(20).fill(true));
  expect(allCommands().filter(({ group }) => group === "Tables").length).toBe(20);
});
