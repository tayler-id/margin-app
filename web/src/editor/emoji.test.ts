import { CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { emojiMatches, emojiSource } from "./emoji";
import { editorLanguage } from "./syntax";

// M33.5: typing `:` and two letters in prose lists the shortcodes from markdown-it-emoji's table,
// those that start with the letters first, eight at most. A pick puts in the shortcode where the
// flavor draws it, and the emoji itself where it does not.

function ask(text: string, drawsShortcodes = true, at = text.length): CompletionResult | null {
  const state = EditorState.create({ doc: text, extensions: [editorLanguage("all")] });
  ensureSyntaxTree(state, text.length, 5000);
  return emojiSource(() => drawsShortcodes)(new CompletionContext(state, at, false)) as CompletionResult | null;
}

test("the shortcodes that start with the letters come first, then those that hold them, eight at most", () => {
  expect(emojiMatches("tad")[0]).toEqual({ name: "tada", emoji: "\u{1F389}" });
  const smile = emojiMatches("smil");
  expect(smile.length).toBe(8);
  const starts = smile.findIndex(({ name }) => !name.startsWith("smil"));
  expect(smile.slice(0, starts < 0 ? smile.length : starts).every(({ name }) => name.startsWith("smil"))).toBe(true);
  expect(smile.slice(starts < 0 ? smile.length : starts).every(({ name }) => name.includes("smil") && !name.startsWith("smil"))).toBe(true);
  expect(emojiMatches("qqqzz")).toEqual([]);
});

test("a pick puts in the shortcode in a flavor that draws it, and the emoji itself in one that does not", () => {
  const drawn = ask("Party :tad");
  expect(drawn?.from).toBe(6);
  expect(drawn?.options[0]).toMatchObject({ label: "\u{1F389} :tada:", apply: ":tada:" });
  expect(ask("Party :tad", false)?.options[0]).toMatchObject({ label: "\u{1F389} :tada:", apply: "\u{1F389}" });
  expect(ask(":tad")?.from).toBe(0);
});

test("no list after a digit or inside a word, with one letter, or in code, front matter, math or a link's address", () => {
  expect(ask("Meet at 10:30")).toBeNull();
  expect(ask("word:tad")).toBeNull();
  expect(ask("Party :t")).toBeNull();
  expect(ask("Some `:tad")).toBeNull();
  expect(ask("---\ntitle: :tad\n---\nbody", true, 15)).toBeNull();
  expect(ask("Go to https://example.com/:tad")).toBeNull();
  const inline = "Sum $x :tad$ more";
  expect(ask(inline, true, inline.indexOf("tad") + 3)).toBeNull();
  const block = "$$\nx :tad\n$$\n";
  expect(ask(block, true, block.indexOf("tad") + 3)).toBeNull();
});
