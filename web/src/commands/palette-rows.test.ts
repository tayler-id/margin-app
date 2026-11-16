import { expect, test } from "vitest";
import { type CommandId, type CommandSpec, chordCaps, type KeyChord, type Mod, type Place, resolveKeys } from "./keys";
import { paletteRows } from "./palette-rows";
import { allCommands } from "./registry";

const chord = (key: string, ...mods: Mod[]): KeyChord => ({ key, mods });
const spec = (id: string, title: string, place: Place, keys: KeyChord[] = [], extra: Partial<CommandSpec> = {}): CommandSpec => ({ id: id as CommandId, title, place, owner: place === "editor" ? "web" : "native", group: "Test", defaultKeys: keys, ...extra });

const commands = [
  spec("native.newNote", "New Note", "panel", [chord("n", "cmd")]),
  spec("native.exportNote", "Export…", "panel"),
  spec("native.showPalette", "Command Palette…", "panel", [chord("p", "cmd", "shift")]),
  spec("search.next", "Select the next note", "search", [chord("ArrowDown")], { fixed: true }),
  spec("editor.bold", "Bold", "editor", [chord("b", "cmd")]),
  spec("editor.fence", "Fenced code block", "editor", [chord("k", "cmd", "shift")]),
  spec("editor.cafe", "Café menu", "editor"),
  spec("editor.inlineCode", "Inline code", "editor"),
  spec("editor.continueList", "Continue a list", "editor", [chord("Enter")], { fixed: true }),
  spec("editor.openLink", "Open a link", "editor", [], { fixed: true, gesture: "⌘-click" }),
];
const resolution = resolveKeys(commands, { version: 1, bindings: {} });
const every: ReadonlySet<Place> = new Set(["panel", "search", "editor"]);
const titles = (query: string, places = every) => paletteRows(query, commands, resolution, places).map(({ title }) => title);

test("an empty query lists every command it can run, in the table's order", () => {
  expect(titles("")).toEqual(["New Note", "Export…", "Bold", "Fenced code block", "Café menu", "Inline code"]);
});

test("rows follow the sheet's group order, so a note's commands come before Undo and Quit", () => {
  const panel = [spec("quit", "Quit", "panel", [], { group: "Margin" }), spec("undo", "Undo", "panel", [], { group: "Edit" }), spec("new", "New", "panel", [], { group: "Note" }), spec("rename", "Rename", "panel", [], { group: "Note" })];
  const rows = paletteRows("", panel, resolveKeys(panel, { version: 1, bindings: {} }), every);
  expect(rows.map(({ title }) => title)).toEqual(["New", "Rename", "Undo", "Quit"]);
});

test("a fixed row and the palette's own row are not offered", () => {
  expect(titles("")).not.toContain("Continue a list");
  expect(titles("")).not.toContain("Open a link");
  expect(titles("")).not.toContain("Select the next note");
  expect(titles("")).not.toContain("Command Palette…");
});

for (const [query, expected] of [
  ["bold", ["Bold"]],
  ["BOLD", ["Bold"]],
  ["note", ["New Note"]],
  ["cafe", ["Café menu"]],
  ["CAFÉ", ["Café menu"]],
  ["code block", ["Fenced code block"]],
  ["block code", ["Fenced code block"]],
  ["  bold  ", ["Bold"]],
  ["zzz", []],
] as const) {
  test(`${JSON.stringify(query)} finds ${JSON.stringify(expected)}`, () => {
    expect(titles(query)).toEqual(expected);
  });
}

test("each row carries its kicker, owner and keycaps", () => {
  expect(paletteRows("", commands, resolution, every).slice(0, 4)).toEqual([
    { id: "native.newNote", title: "New Note", owner: "native", kicker: "Panel", caps: ["⌘", "N"] },
    { id: "native.exportNote", title: "Export…", owner: "native", kicker: "Panel", caps: [] },
    { id: "editor.bold", title: "Bold", owner: "web", kicker: "Editor", caps: ["⌘", "B"] },
    { id: "editor.fence", title: "Fenced code block", owner: "web", kicker: "Editor", caps: ["⇧", "⌘", "K"] },
  ]);
});

test("a rebound command shows the keys it really has", () => {
  const rebound = resolveKeys(commands, { version: 1, bindings: { "editor.bold": [chord("j", "cmd")] } });
  expect(paletteRows("bold", commands, rebound, every)[0]?.caps).toEqual(["⌘", "J"]);
});

test("with the editor out of view, its commands are not offered", () => {
  expect(titles("", new Set(["panel", "search"]))).toEqual(["New Note", "Export…"]);
});

for (const [input, caps] of [
  [chord("b", "cmd"), ["⌘", "B"]],
  [chord("1", "alt", "cmd"), ["⌥", "⌘", "1"]],
  [chord("v", "cmd", "alt", "shift"), ["⌥", "⇧", "⌘", "V"]],
  [chord("Enter", "cmd"), ["⌘", "↩"]],
  [chord("f", "fn"), ["fn", "F"]],
] as const) {
  test(`${JSON.stringify(input)} is the keycaps ${caps.join(" ")}`, () => {
    expect(chordCaps(input)).toEqual(caps);
  });
}

// M19.3: a title typed out in full comes before a longer title that holds its words.
test("a title that matches what was typed comes first, then titles that start with it, then the rest in the table's order", () => {
  const convert = [spec("editor.toTable", "Convert CSV or TSV to Table", "editor"), spec("editor.toCsv", "Convert Table to CSV", "editor"), spec("editor.csvNote", "Note from CSV", "editor"), spec("editor.csvExport", "CSV Export", "editor")];
  const rows = (query: string) => paletteRows(query, convert, resolveKeys(convert, { version: 1, bindings: {} }), every).map(({ title }) => title);
  expect(rows("convert table to csv")).toEqual(["Convert Table to CSV", "Convert CSV or TSV to Table"]);
  expect(rows("csv")).toEqual(["CSV Export", "Convert CSV or TSV to Table", "Convert Table to CSV", "Note from CSV"]);
  expect(rows("note from")).toEqual(["Note from CSV"]);
});

// The owner looked for Review SQL, the guide's name for it, and the palette's row said only Review.
test("Review SQL is found by the words the guide calls it", () => {
  const every = allCommands();
  const real = paletteRows("review sql", every, resolveKeys(every, { version: 1, bindings: {} }), new Set<Place>(["editor"]));
  expect(real.map(({ title }) => title)).toEqual(["Review SQL"]);
});
