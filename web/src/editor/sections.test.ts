import { codeFolding, foldedRanges, foldEffect } from "@codemirror/language";
import { EditorSelection, EditorState, type Extension } from "@codemirror/state";
import { expect, test } from "vitest";
import { moveSection } from "./sections";
import { editorLanguage } from "./syntax";

function stateOf(text: string, caret: number, extra: Extension = []): EditorState {
  return EditorState.create({ doc: text, selection: EditorSelection.cursor(caret), extensions: [editorLanguage("all"), extra] });
}

/** The note and the caret after the move, with the caret written as a "|". Null when nothing moved. */
function moved(text: string, at: string, direction: "up" | "down"): string | null {
  const caret = text.indexOf(at);
  if (caret < 0) throw new Error(`no ${at} in the note`);
  const state = stateOf(text, caret);
  const spec = moveSection(state, direction);
  if (spec === null) return null;
  const next = state.update(spec).state;
  const head = next.selection.main.head;
  const after = next.doc.toString();
  return `${after.slice(0, head)}|${after.slice(head)}`;
}

const nested = ["# Plan", "intro", "## One", "one", "### Deep", "deep", "## Two", "two", "# Next", "next"].join("\n");

test("a section moves past its sibling, and the caret goes with it", () => {
  expect(moved("# A\napple\n\n# B\nbanana\n", "nana", "up")).toBe("# B\nba|nana\n\n# A\napple\n");
  expect(moved("# A\napple\n\n# B\nbanana\n", "apple", "down")).toBe("# B\nbanana\n\n# A\n|apple\n");
});

test("a section takes the headings inside it, and passes a sibling's whole section", () => {
  const swapped = ["# Plan", "intro", "## Two", "two", "## One", "one", "### Deep", "deep", "# Next", "next"].join("\n");
  expect(moved(nested, "## One", "down")).toBe(swapped.replace("## One", "|## One"));
  expect(moved(nested, "two", "up")).toBe(swapped.replace("two", "|two"));
  expect(moved(nested, "deep", "up")).toBeNull();
});

test("nothing moves past a parent's edge, the note's first heading or text before any heading", () => {
  expect(moved(nested, "one", "up")).toBeNull();
  expect(moved(nested, "two", "down")).toBeNull();
  expect(moved(nested, "intro", "up")).toBeNull();
  expect(moved("intro\n# A\na\n# B\nb", "intro", "down")).toBeNull();
  expect(moved("intro\n# A\na\n# B\nb", "a\n", "up")).toBeNull();
  expect(moved(nested, "next", "down")).toBeNull();
});

test("the blank lines between two sections stay between them, and a note without a last newline keeps none", () => {
  expect(moved("# A\na\n\n\n# B\nb\n\n# C\nc", "b\n", "up")).toBe("# B\n|b\n\n\n# A\na\n\n# C\nc");
  expect(moved("# A\na\n# B\nb", "b", "up")).toBe("# B\n|b\n# A\na");
  expect(moved("# A\na\n# B\nb", "a", "down")).toBe("# B\nb\n# A\n|a");
});

test("a caret in the blank lines after its section stays at the end of the section's text", () => {
  expect(moved("# A\na\n\n# B\nb\n\n# C\nc", "\n# C", "up")).toBe("# B\nb|\n\n# A\na\n\n# C\nc");
});

test("a selection that starts in the sibling's section starts the moved section after the move", () => {
  const state = EditorState.create({ doc: "# A\na\n# B\nb", selection: EditorSelection.range(4, 10), extensions: [editorLanguage("all")] });
  const spec = moveSection(state, "up");
  if (spec === null) throw new Error("nothing moved");
  const next = state.update(spec).state;
  expect([next.doc.toString(), next.selection.main.anchor, next.selection.main.head]).toEqual(["# B\nb\n# A\na", 0, 4]);
});

test("an indented heading's section starts at its line", () => {
  expect(moved("  # A\na\n# B\nb", "b", "up")).toBe("# B\n|b\n  # A\na");
});

test("a heading in code or a quote is not a section, and a Setext heading is", () => {
  expect(moved("# A\n```\n# not\n```\n# B\nb", "b", "up")).toBe("# B\n|b\n# A\n```\n# not\n```");
  expect(moved("# A\na\n> # quoted\n# B\nb", "b", "up")).toBe("# B\n|b\n# A\na\n> # quoted");
  expect(moved("Title\n=====\nt\n\nOther\n=====\no", "o", "up")).toBe("Other\n=====\n|o\n\nTitle\n=====\nt");
});

test("a read-only note does not move", () => {
  const state = stateOf("# A\na\n# B\nb", 9, EditorState.readOnly.of(true));
  expect(moveSection(state, "up")).toBeNull();
});

test("folds inside both sections move with their text", () => {
  // Text after the pair, so a fold placed wrongly lands inside the note, where the test sees it.
  const text = ["## One", "one", "### Deep", "deep", "## Two", "two", "more", "# End", "the end of the note, long enough"].join("\n");
  let state = stateOf(text, 0, codeFolding());
  const deep = { from: text.indexOf("### Deep") + 8, to: text.indexOf("deep\n") + 4 };
  const two = { from: text.indexOf("## Two") + 6, to: text.indexOf("more") + 4 };
  state = state.update({ effects: [foldEffect.of(deep), foldEffect.of(two)] }).state;
  const spec = moveSection(state, "down");
  if (spec === null) throw new Error("nothing moved");
  // The fold state refuses folds out of order by throwing, so the update is checked first.
  const update = () => state.update(spec).state;
  expect(update).not.toThrow();
  const next = update();
  const after = next.doc.toString();
  expect(after).toBe(["## Two", "two", "more", "## One", "one", "### Deep", "deep", "# End", "the end of the note, long enough"].join("\n"));
  const folds: [string, string][] = [];
  foldedRanges(next).between(0, after.length, (from, to) => {
    folds.push([after.slice(next.doc.lineAt(from).from, from), after.slice(from, to)]);
  });
  expect(folds).toEqual([
    ["## Two", "\ntwo\nmore"],
    ["### Deep", "\ndeep"],
  ]);
});

test("one move is one undo step", async () => {
  const { history, undo } = await import("@codemirror/commands");
  let state = stateOf(nested, nested.indexOf("## One"), history());
  const spec = moveSection(state, "down");
  if (spec === null) throw new Error("nothing moved");
  state = state.update(spec).state;
  let undone = state;
  undo({ state, dispatch: (tr) => (undone = tr.state) });
  expect(undone.doc.toString()).toBe(nested);
});

test("two quick moves are two undo steps", async () => {
  const { history, undo } = await import("@codemirror/commands");
  let state = stateOf(nested, nested.indexOf("## One"), history());
  for (const direction of ["down", "up"] as const) {
    const spec = moveSection(state, direction);
    if (spec === null) throw new Error("nothing moved");
    state = state.update(spec).state;
  }
  expect(state.doc.toString()).toBe(nested);
  undo({ state, dispatch: (tr) => (state = tr.state) });
  expect(state.doc.toString()).toBe(["# Plan", "intro", "## Two", "two", "## One", "one", "### Deep", "deep", "# Next", "next"].join("\n"));
});

test("who wrote each part of the two sections goes with its text, and ⌘Z and ⇧⌘Z take it back and forth", async () => {
  const { history, redo, undo } = await import("@codemirror/commands");
  const { authorship, authorshipHistory, restoreAuthorship } = await import("../ai/authorship");
  const text = ["# Top", "kept", "## One", "one by ai", "", "## Two", "two by ai", "# End", "end by ai"].join("\n");
  const ai = { kind: "ai", provider: "claude" } as const;
  const span = (words: string) => ({ from: text.indexOf(words), to: text.indexOf(words) + words.length, source: ai });
  let state = stateOf(text, text.indexOf("one by"), [authorship, authorshipHistory, history()]);
  state = state.update({ effects: restoreAuthorship.of([span("by ai"), span("two by"), span("end by ai")]) }).state;
  const quotes = (at: EditorState) => at.field(authorship).spans.map(({ from, to }) => at.sliceDoc(from, to));
  const before = quotes(state);
  expect(before).toEqual(["by ai", "two by", "end by ai"]);
  const spec = moveSection(state, "down");
  if (spec === null) throw new Error("nothing moved");
  state = state.update(spec).state;
  expect(state.doc.toString()).toBe(["# Top", "kept", "## Two", "two by ai", "", "## One", "one by ai", "# End", "end by ai"].join("\n"));
  expect(quotes(state)).toEqual(["two by", "by ai", "end by ai"]);
  const step = (command: typeof undo) => command({ state, dispatch: (tr) => (state = tr.state) });
  step(undo);
  expect(state.doc.toString()).toBe(text);
  expect(quotes(state)).toEqual(before);
  step(redo);
  expect(quotes(state)).toEqual(["two by", "by ai", "end by ai"]);
});
