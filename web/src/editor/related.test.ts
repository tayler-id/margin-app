import { EditorSelection, EditorState } from "@codemirror/state";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CaretSectionWatcher, caretSection, insertAtCaret } from "./related";
import { editorLanguage } from "./syntax";

const note = "Intro line.\n\n# Plan\n\nBody.\n\n```\n# not a heading\n```\n\n## Pricing\n\nTiers start at nine.\n";

function at(text: string): EditorState {
  const doc = text.replace("§", "");
  return EditorState.create({ doc, selection: EditorSelection.cursor(text.indexOf("§")), extensions: [editorLanguage("all")] });
}

function sectionWith(mark: string) {
  const state = at(note.replace(mark, `§${mark}`));
  return caretSection(state, state.selection.main.head);
}

test("the section runs from the heading above the caret to the next heading of any level", () => {
  expect(sectionWith("Body")).toEqual({ index: 0, text: "# Plan\n\nBody.\n\n```\n# not a heading\n```\n\n" });
  expect(sectionWith("Tiers")).toEqual({ index: 1, text: "## Pricing\n\nTiers start at nine.\n" });
});

test("above the first heading the section is the text before it", () => {
  expect(sectionWith("Intro")).toEqual({ index: -1, text: "Intro line.\n\n" });
});

test("a long section sends its first 4,000 characters, since the model reads its first 256 tokens", () => {
  const long = `## Long\n\n${"word ".repeat(2000)}`;
  const state = EditorState.create({ doc: long, selection: EditorSelection.cursor(long.length), extensions: [editorLanguage("all")] });
  expect(caretSection(state, long.length).text).toBe(long.slice(0, 4000));
});

test("Link puts the text at the caret and the caret after it", () => {
  const state = at("Ab§c");
  const next = state.update(insertAtCaret(state, "[[Plan#Pricing]]")).state;
  expect(next.doc.toString()).toBe("Ab[[Plan#Pricing]]c");
  expect(next.selection.main.head).toBe(18);
});

test("Link after a selection keeps the selected text", () => {
  const state = EditorState.create({ doc: "Read the plan.", selection: EditorSelection.range(9, 13) });
  const next = state.update(insertAtCaret(state, " [[Plan]]")).state;
  expect(next.doc.toString()).toBe("Read the plan [[Plan]].");
});

describe("the watcher", () => {
  let posted: [string, string][];
  let open: { id: string; state: EditorState } | null;
  let watcher: CaretSectionWatcher;

  beforeEach(() => {
    vi.useFakeTimers();
    posted = [];
    open = { id: "Plan.md", state: at(note.replace("Body", "§Body")) };
    watcher = new CaretSectionWatcher((id, text) => posted.push([id, text]), () => open);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function moveTo(mark: string) {
    open = { id: open?.id ?? "", state: at(note.replace(mark, `§${mark}`)) };
    watcher.moved();
  }

  test("sends 500 ms after the caret stops, and once a section", () => {
    watcher.opened();
    vi.advanceTimersByTime(499);
    expect(posted).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(posted).toEqual([["Plan.md", "# Plan\n\nBody.\n\n```\n# not a heading\n```\n\n"]]);
    moveTo("Body.");
    vi.advanceTimersByTime(500);
    expect(posted.length).toBe(1);
    moveTo("Tiers");
    vi.advanceTimersByTime(500);
    expect(posted.at(-1)).toEqual(["Plan.md", "## Pricing\n\nTiers start at nine.\n"]);
    expect(posted.length).toBe(2);
  });

  test("a caret that keeps moving sends only where it stops", () => {
    watcher.opened();
    vi.advanceTimersByTime(300);
    moveTo("Tiers");
    vi.advanceTimersByTime(300);
    moveTo("Intro");
    vi.advanceTimersByTime(500);
    expect(posted).toEqual([["Plan.md", "Intro line.\n\n"]]);
  });

  test("a note opened again sends its section even when it is the one sent last, since native cleared its list", () => {
    watcher.opened();
    vi.advanceTimersByTime(500);
    watcher.opened();
    vi.advanceTimersByTime(500);
    expect(posted).toEqual([
      ["Plan.md", "# Plan\n\nBody.\n\n```\n# not a heading\n```\n\n"],
      ["Plan.md", "# Plan\n\nBody.\n\n```\n# not a heading\n```\n\n"],
    ]);
  });

  test("no open note sends nothing, and the next note sends", () => {
    open = null;
    watcher.opened();
    vi.advanceTimersByTime(500);
    expect(posted).toEqual([]);
    open = { id: "Trip.md", state: at("# Trip\n\n§Bags.\n") };
    watcher.opened();
    vi.advanceTimersByTime(500);
    expect(posted).toEqual([["Trip.md", "# Trip\n\nBags.\n"]]);
  });
});
