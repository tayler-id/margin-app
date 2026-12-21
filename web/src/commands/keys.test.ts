import { expect, test } from "vitest";
import { chordLabel, chordName, cmKey, freedChords, type CommandId, type CommandSpec, type KeyChord, type Mod, type Place, resolveKeys, type UserBindings } from "./keys";

const chord = (key: string, ...mods: Mod[]): KeyChord => ({ key, mods });
const spec = (id: string, place: Place, ...defaultKeys: KeyChord[]): CommandSpec => ({ id: id as CommandId, title: id, place, owner: place === "editor" ? "web" : "native", group: "Test", defaultKeys });
const user = (bindings: UserBindings["bindings"]): UserBindings => ({ version: 1, bindings });
const none = user({});
const cmdB = chord("b", "cmd");
const cmdJ = chord("j", "cmd");

function bound(...args: Parameters<typeof resolveKeys>): Record<string, string> {
  return Object.fromEntries(resolveKeys(...args).bound);
}

test("each default key runs its command in its place", () => {
  expect(bound([spec("bold", "editor", cmdB), spec("new", "panel", chord("n", "cmd"))], none)).toEqual({ "editor:cmd+b": "bold", "panel:cmd+n": "new" });
});

test("a rebind replaces the default keys", () => {
  const specs = [spec("bold", "editor", cmdB)];
  expect(bound(specs, user({ bold: [cmdJ] }))).toEqual({ "editor:cmd+j": "bold" });
  expect(resolveKeys(specs, user({ bold: [cmdJ] })).keys.get("bold" as CommandId)).toEqual([cmdJ]);
});

test("an unbind leaves the command with no key", () => {
  const specs = [spec("bold", "editor", cmdB)];
  expect(bound(specs, user({ bold: null }))).toEqual({});
  expect(resolveKeys(specs, user({ bold: null })).keys.get("bold" as CommandId)).toEqual([]);
});

test("a binding for a command nobody has changes nothing", () => {
  expect(bound([spec("bold", "editor", cmdB)], user({ gone: [cmdJ] }))).toEqual({ "editor:cmd+b": "bold" });
});

test("two commands on one chord in one place are a conflict, and the earlier row keeps the key", () => {
  const result = resolveKeys([spec("one", "editor", cmdB), spec("two", "editor", cmdB)], none);
  expect(Object.fromEntries(result.bound)).toEqual({ "editor:cmd+b": "one" });
  expect(result.conflicts).toEqual([{ chord: cmdB, ids: ["one", "two"] }]);
  expect(result.keys.get("two" as CommandId)).toEqual([]);
});

test("a chord the user set beats a default in the same place, and both are named", () => {
  const result = resolveKeys([spec("one", "editor", cmdB), spec("two", "editor", cmdJ)], user({ two: [cmdB] }));
  expect(Object.fromEntries(result.bound)).toEqual({ "editor:cmd+b": "two" });
  expect(result.conflicts).toEqual([{ chord: cmdB, ids: ["one", "two"] }]);
});

test("a panel command keeps a chord it shares with an editor command, since the menu sees the key first", () => {
  const result = resolveKeys([spec("bold", "editor", cmdJ), spec("jump", "panel", chord("k", "cmd"))], user({ jump: [cmdJ] }));
  expect(Object.fromEntries(result.bound)).toEqual({ "panel:cmd+j": "jump" });
  const custom = resolveKeys([spec("bold", "editor", cmdB), spec("jump", "panel", cmdJ)], user({ bold: [cmdJ] }));
  expect(Object.fromEntries(custom.bound)).toEqual({ "panel:cmd+j": "jump" });
  expect(custom.conflicts).toEqual([{ chord: cmdJ, ids: ["bold", "jump"] }]);
  expect(Object.fromEntries(resolveKeys([spec("bold", "editor", cmdJ), spec("jump", "panel", cmdJ)], none).bound)).toEqual({ "panel:cmd+j": "jump" });
});

test("search and editor commands never collide, because only one of them has focus", () => {
  const result = resolveKeys([spec("open", "search", chord("Enter")), spec("list", "editor", chord("Enter"))], none);
  expect(Object.fromEntries(result.bound)).toEqual({ "search:Enter": "open", "editor:Enter": "list" });
  expect(result.conflicts).toEqual([]);
});

test("the order of a chord's modifiers does not matter", () => {
  const result = resolveKeys([spec("one", "editor", chord("k", "cmd", "shift")), spec("two", "editor", chord("K", "shift", "cmd"))], none);
  expect(result.conflicts.map(({ ids }) => ids)).toEqual([["one", "two"]]);
});

test("one command with two chords has both", () => {
  expect(bound([spec("bigger", "panel", chord("+", "cmd"), chord("=", "cmd"))], none)).toEqual({ "panel:cmd++": "bigger", "panel:cmd+=": "bigger" });
});

test("a fixed row keeps its keys whatever the user's bindings say", () => {
  const fixed = { ...spec("list", "editor", chord("Enter")), fixed: true as const };
  expect(bound([fixed], user({ list: null }))).toEqual({ "editor:Enter": "list" });
  expect(bound([fixed], user({ list: [cmdJ] }))).toEqual({ "editor:Enter": "list" });
});

test("an editor command on a text system chord loses to the text system, and the result names it", () => {
  const left = chord("ArrowLeft", "cmd");
  const result = resolveKeys([spec("move", "editor", left)], none);
  expect(Object.fromEntries(result.bound)).toEqual({});
  expect(result.textSystem).toEqual([{ chord: left, id: "move" }]);
});

test("⇧⌘P is free of the text system, so the palette can have it anywhere", () => {
  const palette = chord("p", "cmd", "shift");
  const result = resolveKeys([spec("palette", "editor", palette)], none);
  expect(Object.fromEntries(result.bound)).toEqual({ "editor:shift+cmd+p": "palette" });
  expect(result.textSystem).toEqual([]);
});

test("a panel command on a text system chord keeps it, as ⌘⌫ does in the list", () => {
  const result = resolveKeys([spec("trash", "panel", chord("Backspace", "cmd"))], none);
  expect(Object.fromEntries(result.bound)).toEqual({ "panel:cmd+Backspace": "trash" });
  expect(result.textSystem).toEqual([]);
});

test("a default key nothing holds any more is freed, whether it moved or was unbound", () => {
  const specs = [spec("bold", "editor", cmdB), spec("italic", "editor", chord("i", "cmd"))];
  const freed = (bindings: UserBindings["bindings"]) => freedChords(specs, resolveKeys(specs, user(bindings))).map(chordName);
  expect(freed({})).toEqual([]);
  expect(freed({ bold: null })).toEqual(["cmd+b"]);
  expect(freed({ bold: [cmdJ] })).toEqual(["cmd+b"]);
  expect(freed({ bold: [cmdJ], italic: [cmdB] })).toEqual(["cmd+i"]);
});

test("a default key another command took is not freed", () => {
  const specs = [spec("bold", "editor", cmdB), spec("jump", "panel", cmdJ)];
  expect(freedChords(specs, resolveKeys(specs, user({ bold: null, jump: [cmdB] })))).toEqual([cmdJ]);
});

test("a fixed row, a text system key and a Globe key are never freed", () => {
  const specs = [
    { ...spec("list", "editor", chord("Enter")), fixed: true as const },
    spec("trash", "panel", chord("Backspace", "cmd")),
    spec("full", "panel", chord("f", "fn")),
  ];
  expect(freedChords(specs, resolveKeys(specs, user({ list: null, trash: null, full: null })))).toEqual([]);
});

for (const [input, name, label, cm] of [
  [chord("b", "cmd"), "cmd+b", "⌘B", "Mod-b"],
  [chord("x", "shift", "cmd"), "shift+cmd+x", "⇧⌘X", "Mod-Shift-x"],
  [chord("1", "cmd", "alt"), "alt+cmd+1", "⌥⌘1", "Mod-Alt-1"],
  [chord("f", "ctrl", "cmd"), "ctrl+cmd+f", "⌃⌘F", "Ctrl-Mod-f"],
  [chord("V", "cmd", "alt", "shift"), "alt+shift+cmd+v", "⌥⇧⌘V", "Mod-Alt-Shift-v"],
  [chord("Enter"), "Enter", "↩", "Enter"],
  [chord("Enter", "cmd"), "cmd+Enter", "⌘↩", "Mod-Enter"],
  [chord("Backspace"), "Backspace", "⌫", "Backspace"],
  [chord("Tab", "shift"), "shift+Tab", "⇧Tab", "Shift-Tab"],
  [chord("Escape"), "Escape", "Esc", "Escape"],
  [chord("ArrowDown"), "ArrowDown", "↓", "ArrowDown"],
  [chord("ArrowUp"), "ArrowUp", "↑", "ArrowUp"],
  [chord("/", "cmd"), "cmd+/", "⌘/", "Mod-/"],
  [chord("f", "fn"), "fn+f", "fn F", "f"],
] as const) {
  test(`${name} writes as ${label} and binds as ${cm}`, () => {
    expect(chordName(input)).toBe(name);
    expect(chordLabel(input)).toBe(label);
    expect(cmKey(input)).toBe(cm);
  });
}
