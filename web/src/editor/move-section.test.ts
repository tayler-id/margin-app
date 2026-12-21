import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { sectionToMove } from "./move-section";
import { editorLanguage } from "./syntax";

/** The section to move with the caret where `§` stands, as text, the new note's text and its headings. */
function moved(text: string) {
  const at = text.indexOf("§");
  if (at < 0) throw new Error("no caret mark");
  const doc = text.replace("§", "");
  const found = sectionToMove(EditorState.create({ doc, extensions: [editorLanguage("all")] }), at);
  return found && { section: doc.slice(found.from, found.to), body: found.body, headings: found.headings };
}

const note = "# Harbour\n\nIntro.\n\n## Sizes\n\nForty metres.\n\n### Posts\n\nTwelve.\n\n## Light\n\nLow.\n";

test("the section runs from its heading's line to the next heading of its level or higher", () => {
  expect(moved(note.replace("Forty", "§Forty"))).toEqual({
    section: "## Sizes\n\nForty metres.\n\n### Posts\n\nTwelve.\n\n",
    body: "# Sizes\n\nForty metres.\n\n## Posts\n\nTwelve.\n",
    headings: ["Sizes", "Posts"],
  });
});

test("the caret on the heading's own line, or in a deeper section, takes the deepest section it is in", () => {
  expect(moved(note.replace("## Sizes", "§## Sizes"))?.headings).toEqual(["Sizes", "Posts"]);
  expect(moved(note.replace("Twelve", "Twel§ve"))).toEqual({ section: "### Posts\n\nTwelve.\n\n", body: "# Posts\n\nTwelve.\n", headings: ["Posts"] });
});

test("the last section runs to the note's end", () => {
  expect(moved(note.replace("Low", "§Low"))).toEqual({ section: "## Light\n\nLow.\n", body: "# Light\n\nLow.\n", headings: ["Light"] });
  expect(moved("# A\n\n## B\n\nx§")).toEqual({ section: "## B\n\nx", body: "# B\n\nx\n", headings: ["B"] });
});

test("a level-1 section keeps its levels, and a skipped level stays skipped", () => {
  expect(moved("# Top§\n\n### Deep\n\nx\n\n# Next\n")).toEqual({ section: "# Top\n\n### Deep\n\nx\n\n", body: "# Top\n\n### Deep\n\nx\n", headings: ["Top", "Deep"] });
});

test("closing marks and setext headings are raised too", () => {
  expect(moved("# A\n\n## B ##§\n\n### C ###\n\nx\n")?.body).toEqual("# B ##\n\n## C ###\n\nx\n");
  expect(moved("Top\n===\n\nSub\n---\n\nx§\n\nMore\n===\n")).toEqual({ section: "Sub\n---\n\nx\n\n", body: "Sub\n===\n\nx\n", headings: ["Sub"] });
});

test("a heading in a quote, a list or code is not a section's start", () => {
  expect(moved("# A\n\n> ## Q\n\nx§\n")?.headings).toEqual(["A"]);
  expect(moved("# A\n\n```\n## Code\n```\n\nx§\n")?.body).toEqual("# A\n\n```\n## Code\n```\n\nx\n");
});

test("above the first heading, in a note of none, and on an empty heading, there is nothing to move", () => {
  expect(moved("Intro§\n\n# A\n")).toBeNull();
  expect(moved("Just words§.\n")).toBeNull();
  expect(moved("# A\n\n##§\n\nx\n")).toBeNull();
});

test("an empty heading inside the section names no heading", () => {
  expect(moved("# A§\n\n##\n\nx\n")?.headings).toEqual(["A"]);
});
