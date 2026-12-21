import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { headingPath } from "./breadcrumbs";
import { editorLanguage } from "./syntax";

/** The heading path with the caret where `§` stands, as each heading's text. */
function path(text: string): string[] {
  const at = text.indexOf("§");
  if (at < 0) throw new Error("no caret mark");
  const state = EditorState.create({ doc: text.replace("§", ""), extensions: [editorLanguage("all")] });
  return headingPath(state, at).map(({ text: words }) => words);
}

const note = "# Harbour\n\nIntro.\n\n## Sizes\n\n### Pier\n\nForty metres.\n\n## Light\n\nLow.\n\n# Town\n\nStreets.\n";

test("the path is each heading whose section holds the caret, outermost first", () => {
  expect(path(note.replace("Forty", "§Forty"))).toEqual(["Harbour", "Sizes", "Pier"]);
  expect(path(note.replace("Low.", "Lo§w."))).toEqual(["Harbour", "Light"]);
  expect(path(note.replace("Intro.", "Intro.§"))).toEqual(["Harbour"]);
  expect(path(note.replace("Streets", "§Streets"))).toEqual(["Town"]);
});

test("a caret on a heading's own line is in its section, from the line's start", () => {
  expect(path(note.replace("### Pier", "§### Pier"))).toEqual(["Harbour", "Sizes", "Pier"]);
  expect(path(note.replace("## Light", "## Li§ght"))).toEqual(["Harbour", "Light"]);
});

test("a skipped level stays as written, and a heading closes the deeper ones before it", () => {
  expect(path("# A\n\n### C\n\nx§\n")).toEqual(["A", "C"]);
  expect(path("# A\n\n### C\n\n## B\n\nx§\n")).toEqual(["A", "B"]);
  expect(path("### Deep first\n\n# Top\n\nx§\n")).toEqual(["Top"]);
});

test("setext headings count, at levels 1 and 2", () => {
  expect(path("Title\n=====\n\nSub\n---\n\nx§\n")).toEqual(["Title", "Sub"]);
  expect(path("Title\n=====\n\nSub\n--§-\n")).toEqual(["Title", "Sub"]);
});

test("a heading in a quote, a list or code starts no section", () => {
  expect(path("# A\n\n> ## Quoted\n\nx§\n")).toEqual(["A"]);
  expect(path("# A\n\n- ## Listed\n\nx§\n")).toEqual(["A"]);
  expect(path("# A\n\n```\n## Code\n```\n\nx§\n")).toEqual(["A"]);
});

test("above the first heading and in a note of none, the path is empty", () => {
  expect(path("Intro§\n\n# A\n")).toEqual([]);
  expect(path("Plain words§ only.\n")).toEqual([]);
  expect(path("§")).toEqual([]);
});

test("a note that is not yet parsed down to the caret is parsed that far first", () => {
  // A new note's state is parsed only some way in, about 3,000 characters here, so 12,000 is past it
  // and still little enough to parse well inside the 200 ms the path allows on a busy Mac.
  const text = `# Top\n\n${"Plain words in a paragraph of the note.\n\n".repeat(300)}## Bottom\n\nx`;
  const state = EditorState.create({ doc: text, extensions: [editorLanguage("all")] });
  expect(headingPath(state, text.length).map(({ text: words }) => words)).toEqual(["Top", "Bottom"]);
});

test("an empty heading closes a section but shows no name of its own", () => {
  expect(path("# A\n\n## B\n\n##\n\nx§\n")).toEqual(["A"]);
});

test("a heading's text loses its marks, and the path knows where each heading's text ends", () => {
  const text = "# One #\n\n##   Two words  ##\n\nx\n";
  const state = EditorState.create({ doc: text, extensions: [editorLanguage("all")] });
  expect(headingPath(state, text.length).map(({ level, text: words, end }) => [level, words, text.slice(end - words.length, end)])).toEqual([
    [1, "One", "One"],
    [2, "Two words", "Two words"],
  ]);
  expect(headingPath(state, text.length).map(({ end }) => end)).toEqual([5, 23]);
});
