import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { chordName, type KeyChord, type Mod } from "../commands/keys";
import { builtinKeys } from "./builtin-keys";

interface NativeCommand {
  readonly id: string;
  readonly place: string;
  readonly defaultKeys: readonly KeyChord[];
}

const native = JSON.parse(readFileSync(join(__dirname, "../../../bridge/native-commands.json"), "utf8")) as NativeCommand[];

const cmMods: Readonly<Record<string, Mod>> = { Mod: "cmd", Cmd: "cmd", Meta: "cmd", Ctrl: "ctrl", Alt: "alt", Shift: "shift" };

/** A CodeMirror key name, such as "Mod-Shift-z", as chordName writes it. */
function chordOf(name: string): string {
  const parts = name.split(/-(?!$)/);
  const key = parts.pop() ?? "";
  return chordName({ key, mods: parts.map((part) => cmMods[part] ?? "fn") });
}

/** Every chord the page's built-in keys take on a Mac, with each binding's shifted twin. */
function builtinChords(): ReadonlySet<string> {
  return new Set(
    builtinKeys.flatMap((binding) => {
      const name = binding.mac ?? binding.key;
      if (!name) return [];
      return binding.shift ? [chordOf(name), chordOf(`Shift-${name}`)] : [chordOf(name)];
    }),
  );
}

test("the page's built-in keys leave the panel's menu chords to native, and keep the editing ones", () => {
  const taken = builtinChords();
  const shared = native
    .filter(({ place }) => place === "panel")
    .flatMap(({ id, defaultKeys }) => defaultKeys.map((chord) => `${chordName(chord)} ${id}`))
    .filter((entry) => taken.has(entry.split(" ")[0] ?? ""))
    .sort();
  // The page runs these itself in the note, as a text field does, and native runs them elsewhere.
  expect(shared).toEqual([
    "cmd+Backspace native.trashNote",
    "cmd+Enter native.createFromSearch",
    "cmd+a native.selectAll",
    "cmd+z native.undo",
    "shift+cmd+z native.redo",
  ]);
});
