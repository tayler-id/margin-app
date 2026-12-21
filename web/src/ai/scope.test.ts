import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { editorLanguage } from "../editor/syntax";
import { scopeOf } from "./scope";

const note = "Intro line\n\n# One\n\nFirst section\n\n## One A\n\nNested\n\n# Two\n\nLast section\n";

function scope(text: string, from: number, to = from) {
  const state = EditorState.create({ doc: text, selection: EditorSelection.single(from, to), extensions: [editorLanguage("all")] });
  ensureSyntaxTree(state, text.length, 5000);
  const { kind, from: start, to: end } = scopeOf(state);
  return { kind, text: text.slice(start, end) };
}

const at = (words: string) => note.indexOf(words);

test("a selection is the scope, whatever section it sits in", () => {
  expect(scope(note, at("First"), at("First") + 5)).toEqual({ kind: "selection", text: "First" });
});

test("a selection of the whole note is the note, so Claude's Send bar still shows", () => {
  expect(scope(note, 0, note.length).kind).toBe("note");
  expect(scope(note, 0, note.trimEnd().length).kind).toBe("note");
  expect(scope(note, 1, note.length).kind).toBe("selection");
});

test("with no selection, the caret's section runs to the next heading at its level or above", () => {
  expect(scope(note, at("First"))).toEqual({ kind: "section", text: "# One\n\nFirst section\n\n## One A\n\nNested" });
});

test("a nested section stops at the next heading above it", () => {
  expect(scope(note, at("Nested"))).toEqual({ kind: "section", text: "## One A\n\nNested" });
});

test("the last section runs to the end of the note, without its final newline", () => {
  expect(scope(note, at("Last"))).toEqual({ kind: "section", text: "# Two\n\nLast section" });
});

test("a caret on the heading itself is in that section", () => {
  expect(scope(note, at("# Two"))).toEqual({ kind: "section", text: "# Two\n\nLast section" });
});

test("before the first heading, the scope is the note", () => {
  expect(scope(note, at("Intro")).kind).toBe("note");
});

test("a note with no heading is the note", () => {
  expect(scope("Just words\n", 3)).toEqual({ kind: "note", text: "Just words" });
});

test("a # inside a code block is not a heading", () => {
  const fenced = "# Real\n\n```\n# not a heading\n```\n\nAfter\n";
  expect(scope(fenced, fenced.indexOf("After"))).toEqual({ kind: "section", text: fenced.trimEnd() });
});
