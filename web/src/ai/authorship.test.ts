import { EditorState } from "@codemirror/state";
import { describe, expect, test } from "vitest";
import type { AuthorshipSource, AuthorshipSpan } from "../bridge/protocol";
import { aiWritten, authorship, authorshipHistory, reanchor, restoreAuthorship, savedAuthorship } from "./authorship";

const ai: AuthorshipSource = { kind: "ai", provider: "claude", model: "claude-opus-5-5", at: "2026-11-06T12:00:00.000Z" };
const you: AuthorshipSource = { kind: "you" };
const unknown: AuthorshipSource = { kind: "unknown" };

const open = (doc: string) => EditorState.create({ doc, extensions: [authorship] });

function accepted(state: EditorState, from: number, to: number, insert: string): EditorState {
  return state.update({ changes: { from, to, insert }, annotations: aiWritten.of(ai), userEvent: "input.ai" }).state;
}

function edit(state: EditorState, from: number, to: number, insert: string, userEvent: string): EditorState {
  return state.update({ changes: { from, to, insert }, userEvent }).state;
}

const read = (state: EditorState) => savedAuthorship(state)?.map(({ quote, source }) => [source.kind, quote]);

describe("what a note records", () => {
  test("accepted text is AI's, with what wrote it and the text itself", () => {
    expect(savedAuthorship(accepted(open("one two"), 4, 7, "dos"))).toEqual([{ from: 4, to: 7, quote: "dos", source: ai }]);
  });

  test("every change of one accept gets a span", () => {
    const state = open("one two three").update({ changes: [{ from: 0, to: 3, insert: "uno" }, { from: 8, to: 13, insert: "tres" }], annotations: aiWritten.of(ai), userEvent: "input.ai" }).state;
    expect(read(state)).toEqual([["ai", "uno"], ["ai", "tres"]]);
  });

  test("a note with no AI text records nothing, whatever the user does", () => {
    const typed = edit(open("one"), 3, 3, " two", "input.type");
    expect(savedAuthorship(edit(typed, 0, 0, "zero ", "input.paste"))).toBeUndefined();
  });

  test("an edit before a span moves it, and an edit after leaves it", () => {
    const state = accepted(open("one two"), 4, 7, "dos");
    const moved = edit(edit(state, 0, 0, "zero ", "input.type"), 12, 12, " end", "input.type");
    expect(savedAuthorship(moved)).toEqual([{ from: 9, to: 12, quote: "dos", source: ai }]);
  });

  test("a word retyped inside AI text is the user's, and the AI text either side stays AI's", () => {
    const state = edit(accepted(open("x"), 0, 1, "uno dos tres"), 4, 7, "DOS", "input.type");
    expect(read(state)).toEqual([["ai", "uno "], ["you", "DOS"], ["ai", " tres"]]);
  });

  test("typing on from a retyped word stays the user's", () => {
    const retyped = edit(accepted(open("x"), 0, 1, "uno dos tres"), 4, 7, "D", "input.type");
    expect(read(edit(retyped, 5, 5, "OS", "input.type"))).toEqual([["ai", "uno "], ["you", "DOS"], ["ai", " tres"]]);
  });

  test("text pasted over AI text is unknown", () => {
    expect(read(edit(accepted(open("x"), 0, 1, "uno dos tres"), 4, 7, "pasted", "input.paste"))).toEqual([["ai", "uno "], ["unknown", "pasted"], ["ai", " tres"]]);
  });

  test("typing right beside AI text is not part of it", () => {
    const state = accepted(open("one two"), 4, 7, "dos");
    expect(read(edit(edit(state, 7, 7, "!", "input.type"), 4, 4, "¡", "input.type"))).toEqual([["ai", "dos"]]);
  });

  test("deleting inside a span shrinks it, and deleting all of it empties the record", () => {
    const state = accepted(open("x"), 0, 1, "uno dos");
    const shorter = edit(state, 3, 7, "", "delete.backward");
    expect(read(shorter)).toEqual([["ai", "uno"]]);
    expect(savedAuthorship(edit(shorter, 0, 3, "", "delete.backward"))).toEqual([]);
  });

  test("undo brings text back without calling it the user's", () => {
    const state = accepted(open("x"), 0, 1, "uno dos tres");
    const gone = edit(state, 4, 7, "", "delete.backward");
    expect(read(edit(gone, 4, 4, "dos", "undo"))).toEqual([["ai", "uno "], ["ai", " tres"]]);
  });

  test("a span from the file restores, and saves again with its text", () => {
    const span = { from: 4, to: 7, source: ai };
    const state = open("one two").update({ effects: restoreAuthorship.of([span]) }).state;
    expect(savedAuthorship(state)).toEqual([{ ...span, quote: "two" }]);
  });

  test("restoring the spans a note opens with is not a step ⌘Z takes back", async () => {
    const { history, undo } = await import("@codemirror/commands");
    const span = { from: 4, to: 7, source: ai };
    let state = EditorState.create({ doc: "one two", extensions: [authorship, authorshipHistory, history()] });
    state = state.update({ effects: restoreAuthorship.of([span]) }).state;
    undo({ state, dispatch: (tr) => (state = tr.state) });
    expect(savedAuthorship(state)).toEqual([{ ...span, quote: "two" }]);
  });

  test("a touching pair from one run reads as one span", () => {
    const state = accepted(accepted(open("ab"), 0, 1, "A"), 1, 2, "B");
    expect(read(state)).toEqual([["ai", "AB"]]);
  });
});

describe("after an edit outside Margin", () => {
  const span = (from: number, quote: string, source = ai): AuthorshipSpan => ({ from, to: from + quote.length, quote, source });

  test("a span still in place stays", () => {
    expect(reanchor([span(4, "dos")], "uno dos")).toEqual([{ from: 4, to: 7, source: ai }]);
  });

  test("a span whose text moved finds it by its quote", () => {
    expect(reanchor([span(4, "dos")], "a new first line\nuno dos")).toEqual([{ from: 21, to: 24, source: ai }]);
  });

  test("a span whose text is gone drops", () => {
    expect(reanchor([span(4, "dos"), span(8, "tres")], "uno dos and more")).toEqual([{ from: 4, to: 7, source: ai }]);
  });

  test("the nearest copy wins", () => {
    expect(reanchor([span(10, "dos")], "dos dos dos dos")).toEqual([{ from: 8, to: 11, source: ai }]);
  });

  test("two spans with one quote take a copy each", () => {
    expect(reanchor([span(0, "dos", you), span(4, "dos")], "x dos y dos")).toEqual([{ from: 2, to: 5, source: you }, { from: 8, to: 11, source: ai }]);
  });

  test("an empty quote cannot anchor", () => {
    expect(reanchor([span(0, "", unknown)], "text")).toEqual([]);
  });
});
