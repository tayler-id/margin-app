// @vitest-environment happy-dom
import { history, undo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, expect, test } from "vitest";
import { acceptAll, acceptHunk, endProposal, growProposal, openProposal, proposal, proposalOf, stopRun } from "./proposal";

let view: EditorView;

function open(text: string): EditorView {
  view = new EditorView({ state: EditorState.create({ doc: text, extensions: [history(), proposal] }), parent: document.body });
  return view;
}

afterEach(() => view.destroy());

const text = () => view.state.doc.toString();

function propose(reply: string, from = 0, to = view.state.doc.length): void {
  view.dispatch({ effects: openProposal.of({ run: 1, from, to }) });
  view.dispatch({ effects: growProposal.of({ run: 1, text: reply }) });
  view.dispatch({ effects: endProposal.of({ run: 1, finish: { kind: "done" } }) });
}

/** History joins changes made within 500 ms that touch, so only a fast test can see the isolation. */
test("an accept right after typing is its own undo step", () => {
  open("note");
  view.dispatch({ changes: { from: 0, insert: "zero " }, userEvent: "input.type" });
  propose("ZERO note");
  acceptHunk(view, 1);
  expect(text()).toBe("ZERO note");
  undo(view);
  expect(text()).toBe("zero note");
});

/** Typing joins the event before it, so without the isolation one ⌘Z would take the accept away with the typing. */
test("typing right after an accept is a separate undo step", () => {
  open("note");
  propose("NOTE");
  acceptHunk(view, 1);
  view.dispatch({ changes: { from: 4, insert: "s" }, userEvent: "input.type" });
  expect(text()).toBe("NOTEs");
  undo(view);
  expect(text()).toBe("NOTE");
});

test("typing right after Accept All is a separate undo step", () => {
  open("note");
  propose("NOTE");
  acceptAll(view);
  view.dispatch({ changes: { from: 4, insert: "s" }, userEvent: "input.type" });
  undo(view);
  expect(text()).toBe("NOTE");
});

// M25-P2-1: a read-only note must stay as it opened.
test("a read-only note refuses Accept and Accept All", () => {
  view = new EditorView({ state: EditorState.create({ doc: "one two", extensions: [history(), proposal, EditorState.readOnly.of(true)] }), parent: document.body });
  // Plain words, so a protected-detail flag cannot be what holds the hunk back.
  propose("one dos");
  acceptHunk(view, 1);
  acceptAll(view);
  expect(text()).toBe("one two");
});

// M25-P2-6: a reply that repeats a placeholder must not write it into the note.
test("a hunk that would insert a placeholder is dropped", () => {
  open("one <!-- margin:protect -->x<!-- /margin:protect --> two");
  view.dispatch({ effects: openProposal.of({ run: 1, from: 0, to: view.state.doc.length, passages: ["<!-- margin:protect -->x<!-- /margin:protect -->"] }) });
  view.dispatch({ effects: growProposal.of({ run: 1, text: "uno ⟦margin-protected-1⟧ two ⟦margin-protected-1⟧" }) });
  view.dispatch({ effects: endProposal.of({ run: 1, finish: { kind: "done" } }) });
  expect(proposalOf(view.state)?.hunks.map(({ insert }) => insert)).toEqual(["uno"]);
});

// M25-P3-3: Accept All with nothing to accept must not throw the proposal away.
test("Accept All with every hunk stale leaves the proposal open", () => {
  open("one two three");
  propose("one 2 three");
  view.dispatch({ changes: { from: 5, insert: "x" }, userEvent: "input.type" });
  expect(acceptAll(view)).toBe(false);
  expect(proposalOf(view.state)).not.toBeNull();
});

test("Accept All on the Send bar does nothing", () => {
  open("one two");
  view.dispatch({ effects: openProposal.of({ run: 1, from: 0, to: 7, asking: "Claude gets this note", send: () => {} }) });
  expect(acceptAll(view)).toBe(false);
  expect(proposalOf(view.state)?.status).toBe("asking");
});

test("a stale hunk refuses Accept, whoever asks", () => {
  open("one two three");
  propose("one 2 three");
  view.dispatch({ changes: { from: 5, insert: "x" }, userEvent: "input.type" });
  expect(proposalOf(view.state)?.hunks.map(({ state }) => state)).toEqual(["stale"]);
  acceptHunk(view, 1);
  expect(text()).toBe("one txwo three");
});

test("a hunk accepted once cannot apply twice", () => {
  open("one two three four");
  propose("1 two three 4");
  acceptHunk(view, 1);
  acceptHunk(view, 1);
  expect(text()).toBe("1 two three four");
});

test("text that arrives after a stop stays out of the reply", () => {
  open("one two");
  view.dispatch({ effects: openProposal.of({ run: 1, from: 0, to: 7 }) });
  view.dispatch({ effects: growProposal.of({ run: 1, text: "one" }) });
  stopRun(view);
  view.dispatch({ effects: growProposal.of({ run: 1, text: " late" }) });
  expect(proposalOf(view.state)?.reply).toBe("one");
});

test("another run's text and end change nothing", () => {
  open("one two");
  view.dispatch({ effects: openProposal.of({ run: 2, from: 0, to: 7 }) });
  view.dispatch({ effects: growProposal.of({ run: 1, text: "stale run" }) });
  view.dispatch({ effects: endProposal.of({ run: 1, finish: { kind: "done" } }) });
  expect(proposalOf(view.state)?.reply).toBe("");
  expect(proposalOf(view.state)?.status).toBe("writing");
});

test("a selection's final newline stays, though a reply rarely ends with one", () => {
  open("one two\n");
  propose("uno two");
  expect(proposalOf(view.state)?.hunks.map(({ insert }) => insert)).toEqual(["uno"]);
  acceptHunk(view, 1);
  expect(text()).toBe("uno two\n");
});

test("a reply's final newline does not count as a change", () => {
  open("one two");
  propose("one two\n");
  expect(proposalOf(view.state)?.hunks).toEqual([]);
});

for (const [kind, status] of [["length", "short"], ["cancelled", "stopped"], ["refused", "refused"], ["failed", "failed"]] as const) {
  test(`a run that ends ${kind} reads ${status}`, () => {
    open("one two");
    view.dispatch({ effects: openProposal.of({ run: 1, from: 0, to: 7 }) });
    view.dispatch({ effects: endProposal.of({ run: 1, finish: { kind, reason: "why" } }) });
    expect(proposalOf(view.state)?.status).toBe(status);
  });
}
