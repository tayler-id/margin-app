// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { decodeNativeToWeb, type NativeCommand } from "../bridge/protocol";
import { chordLabel } from "../commands/keys";
import { resolved, setNativeCommands, setUserBindings } from "../commands/registry";
import { sheetRows } from "../commands/sheet-rows";
import { toggleShortcutSheet } from "./sheet";

/** What native really publishes. A Swift test keeps this file equal to `NativeCommands.all()`. */
const native = JSON.parse(readFileSync(join(__dirname, "../../../bridge/native-commands.json"), "utf8")) as NativeCommand[];

afterEach(() => {
  document.querySelector<HTMLButtonElement>(".sheet-done")?.click();
  setNativeCommands([]);
  setUserBindings({ version: 1, bindings: {} });
});

function shown(): { group: string; action: string; keys: string }[] {
  toggleShortcutSheet(() => {});
  return [...document.querySelectorAll(".sheet section")].flatMap((section) =>
    [...section.querySelectorAll(".sheet-row")].map((row) => ({
      group: section.querySelector("h3")?.textContent ?? "",
      action: row.querySelector(".sheet-action")?.textContent ?? "",
      keys: row.querySelector(".sheet-keys")?.textContent ?? "",
    })),
  );
}

const sorted = <T>(rows: readonly T[]) => [...rows].map((row) => JSON.stringify(row)).sort();

test("the sheet's rows are the registry's rows", () => {
  setNativeCommands(native);
  expect(sorted(shown())).toEqual(sorted(sheetRows()));
  expect(sheetRows().length).toBeGreaterThan(40);
});

test("every native command with a key is on the sheet, with its keys as menus write them", () => {
  setNativeCommands(native);
  const rows = shown();
  const keyed = native.filter(({ defaultKeys }) => defaultKeys.length > 0);
  expect(keyed.length).toBeGreaterThan(25);
  for (const { title, group, defaultKeys } of keyed) {
    expect(rows).toContainEqual({ group, action: title, keys: defaultKeys.map(chordLabel).join(" ") });
  }
});

test("a command with no key stays off the sheet", () => {
  setNativeCommands(native);
  expect(native.map(({ title }) => title)).toContain("Export…");
  expect(shown().map(({ action }) => action)).not.toContain("Export…");
});

for (const [group, action, keys] of [
  ["Note", "Find Notes", "⌘L"],
  ["Note", "Create Note from Search", "⌘↩"],
  ["Note", "Move to Trash", "⌘⌫"],
  ["Edit", "Redo", "⇧⌘Z"],
  ["Edit", "Paste and Match Style", "⌥⇧⌘V"],
  ["Edit", "Copy Answer", "⌥⇧⌘C"],
  ["View", "Bigger", "⌘+ ⌘="],
  ["View", "Keyboard Shortcuts", "⌘/"],
  ["View", "Command Palette…", "⇧⌘P"],
  ["Window", "Keep on Top", "⌃⌘P"],
  ["Window", "Enter Full Screen", "⌃⌘F fn F ⇧⌘F"],
  ["Search field", "Select the next note", "↓"],
  ["Search field", "Open the note, or create one", "↩"],
  ["Blocks", "Heading 1 to 6", "⌥⌘1–6"],
  ["Links", "Open a link", "⌘-click"],
] as const) {
  test(`${action} reads ${keys} under ${group}`, () => {
    setNativeCommands(native);
    expect(sheetRows()).toContainEqual({ group, action, keys });
  });
}

test("a rebound heading gets a row of its own, since the six no longer share a pattern", () => {
  setUserBindings({ version: 1, bindings: { "editor.heading2": [{ key: "h", mods: ["ctrl", "cmd"] }] } });
  const rows = sheetRows().filter(({ action }) => action.startsWith("Heading"));
  expect(rows.map(({ action }) => action)).toEqual(["Heading 1", "Heading 2", "Heading 3", "Heading 4", "Heading 5", "Heading 6"]);
  expect(rows[1]?.keys).toBe("⌃⌘H");
});

test("the sheet shows a rebind", () => {
  setUserBindings({ version: 1, bindings: { "editor.bold": [{ key: "j", mods: ["cmd"] }] } });
  expect(sheetRows()).toContainEqual({ group: "Format", action: "Bold", keys: "⌘J" });
});

test("what native publishes passes the page's strict decoder", () => {
  expect(decodeNativeToWeb({ type: "commands", list: native })).toEqual({ type: "commands", list: native });
});

test("the default keys of both halves share no chord, and none is the text system's", () => {
  setNativeCommands(native);
  expect(resolved().conflicts).toEqual([]);
  expect(resolved().textSystem).toEqual([]);
});
