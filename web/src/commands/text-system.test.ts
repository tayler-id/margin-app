import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";
import { chordName, type KeyChord, type Mod } from "./keys";
import { textSystemChords } from "./text-system";

const dictionary = "/System/Library/Frameworks/AppKit.framework/Resources/StandardKeyBinding.dict";
const prefixes: Readonly<Record<string, Mod>> = { "^": "ctrl", "~": "alt", $: "shift", "@": "cmd" };
const named: Readonly<Record<number, string>> = {
  0xf700: "ArrowUp",
  0xf701: "ArrowDown",
  0xf702: "ArrowLeft",
  0xf703: "ArrowRight",
  0x7f: "Backspace",
  0xf728: "Delete",
  0xf729: "Home",
  0xf72b: "End",
  0xf72c: "PageUp",
  0xf72d: "PageDown",
  0x1b: "Escape",
  0x9: "Tab",
  0xd: "Enter",
};

/** A dictionary key as a chord, or null for a plain key, a function key or a control character. */
function chordOf(entry: string): KeyChord | null {
  const mods: Mod[] = [];
  let rest = entry;
  while (rest.length > 1 && prefixes[rest.charAt(0)]) {
    mods.push(prefixes[rest.charAt(0)] as Mod);
    rest = rest.slice(1);
  }
  if (rest.length !== 1 || !mods.some((mod) => mod !== "shift")) return null;
  const code = rest.charCodeAt(0);
  const name = named[code];
  if (name) return { key: name, mods };
  if (code < 0x20 || code >= 0x7f) return null;
  return /[A-Z]/.test(rest) ? { key: rest.toLowerCase(), mods: [...mods, "shift"] } : { key: rest, mods };
}

const bindings = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", dictionary], { encoding: "utf8" })) as Record<string, unknown>;
const live = Object.entries(bindings)
  .filter(([, action]) => action !== "noop:")
  .flatMap(([entry]) => {
    const chord = chordOf(entry);
    return chord ? [chordName(chord)] : [];
  });

test("the table holds exactly the chords this Mac's text system binds", () => {
  expect([...new Set(live)].sort()).toEqual([...textSystemChords].sort());
});

test("macOS binds nothing to ⇧⌘P or ⌃⌘P, the palette's key and Keep on Top's", () => {
  expect(live).toContain("cmd+ArrowLeft");
  expect(live).not.toContain("shift+cmd+p");
  expect(live).not.toContain("ctrl+cmd+p");
});
