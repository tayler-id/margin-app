import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { compareFlavors, featureLines, type FlavorRow, flavorRows, longest, readBlocks, type Reader } from "./compare";
import { profileNames } from "./names";

// Line 1 a heading, 3 a wikilink and a highlight, 5 and 6 a callout with a title, 8 a task, 10 and 11 two lines of one paragraph.
const note = "# Title\n\nSee [[Other note]] and ==this==.\n\n> [!tip] A tip\n> body\n\n- [ ] task\n\none\ntwo\n";

test("a flavor that reads a feature the note's flavor lacks is counted where the feature is used", () => {
  expect(compareFlavors(note, "all", "obsidian")).toEqual({
    places: 1,
    line: 10,
    changes: [{ extension: "breaks", gained: true, places: 1, line: 10 }],
    other: null,
  });
  expect(compareFlavors("| a | b |\n| - | - |\n| 1 | 2 |\n\nVisit www.example.com now.\n", "commonmark", "github")).toEqual({
    places: 2,
    line: 1,
    changes: [
      { extension: "tables", gained: true, places: 1, line: 1 },
      { extension: "autolinks", gained: true, places: 1, line: 5 },
    ],
    other: null,
  });
});

test("a flavor that lacks features the note uses names each, and one place can have two", () => {
  // A GitHub alert takes no title, so the callout on line 5 is not one there.
  expect(compareFlavors(note, "all", "github")).toEqual({
    places: 2,
    line: 3,
    changes: [
      { extension: "callouts", gained: false, places: 1, line: 5 },
      { extension: "wikilinks", gained: false, places: 1, line: 3 },
      { extension: "highlight", gained: false, places: 1, line: 3 },
    ],
    other: null,
  });
});

test("the features are named in the matrix's order, each with its own first line", () => {
  expect(compareFlavors(note, "all", "commonmark")).toEqual({
    places: 4,
    line: 1,
    changes: [
      { extension: "taskLists", gained: false, places: 1, line: 8 },
      { extension: "callouts", gained: false, places: 1, line: 5 },
      { extension: "wikilinks", gained: false, places: 1, line: 3 },
      { extension: "highlight", gained: false, places: 1, line: 3 },
      { extension: "headingAnchors", gained: false, places: 1, line: 1 },
    ],
    other: null,
  });
});

test("a place two features each read alone is named for both, and one they read alike is no place", () => {
  // With no title this is a GitHub alert and a callout, and All has both.
  const alert = "> [!tip]\n> body\n";
  expect(compareFlavors(alert, "all", "github")).toEqual({ places: 0, line: undefined, changes: [], other: null });
  expect(compareFlavors(alert, "all", "commonmark")).toEqual({
    places: 1,
    line: 1,
    changes: [
      { extension: "githubAlerts", gained: false, places: 1, line: 1 },
      { extension: "callouts", gained: false, places: 1, line: 1 },
    ],
    other: null,
  });
  expect(compareFlavors(alert, "github", "commonmark").changes).toEqual([{ extension: "githubAlerts", gained: false, places: 1, line: 1 }]);
  // Obsidian breaks at each Return, which does nothing inside the callout it draws here, so breaks are not named.
  expect(compareFlavors(alert, "commonmark", "obsidian").changes).toEqual([{ extension: "callouts", gained: true, places: 1, line: 1 }]);
  expect(compareFlavors(alert, "commonmark", "all").changes).toEqual([
    { extension: "githubAlerts", gained: true, places: 1, line: 1 },
    { extension: "callouts", gained: true, places: 1, line: 1 },
  ]);
});

test("the note is read no more often than the answer needs", () => {
  let readings = 0;
  const counting: Reader = (...given) => {
    readings += 1;
    return readBlocks(...given);
  };
  const count = (run: () => unknown): number => {
    readings = 0;
    run();
    return readings;
  };
  // Two flavors that agree: one reading each.
  expect(count(() => compareFlavors("plain words\n", "commonmark", "all", counting))).toBe(2);
  // All and Obsidian differ in 16 features, and each is tried once.
  expect(count(() => compareFlavors(note, "all", "obsidian", counting))).toBe(18);
  // All and CommonMark differ in 27, and a place none explains alone has each tried the other way too.
  expect(count(() => compareFlavors("> [!tip]\n> body\n", "all", "commonmark", counting))).toBe(56);
  // The list reads the note once as each of the six flavors.
  expect(count(() => flavorRows(note, "all", counting))).toBe(6);
  // A row's features are worked out when they are first asked for, and once: 2 readings and 27 features for CommonMark.
  const [commonmark] = flavorRows(note, "all", counting);
  const alike = flavorRows("plain words\n", "all", counting)[0];
  expect(count(() => commonmark?.features())).toBe(29);
  expect(count(() => commonmark?.features())).toBe(0);
  expect(commonmark?.features().length).toBe(5);
  expect(count(() => alike?.features())).toBe(0);
  expect(alike?.features()).toEqual([]);
  expect(count(() => flavorRows("a".repeat(100001), "all", counting))).toBe(0);
});

test("a thing only the other flavor draws a block for is a place: front matter and a table of contents shown as text", () => {
  // CommonMark draws the front matter as a rule and a heading, on lines 1 and 2, where All draws nothing.
  expect(compareFlavors("---\ntitle: a\n---\n\n# H\n\ntext\n", "all", "commonmark")).toEqual({
    places: 3,
    line: 1,
    changes: [
      { extension: "frontMatter", gained: false, places: 2, line: 1 },
      { extension: "headingAnchors", gained: false, places: 1, line: 5 },
    ],
    other: null,
  });
  expect(compareFlavors("text[^1]\n\n[^1]: note\n\n[TOC]\n\n# H\n", "all", "commonmark")).toEqual({
    places: 3,
    line: 1,
    changes: [
      { extension: "footnotes", gained: false, places: 1, line: 1 },
      { extension: "headingAnchors", gained: false, places: 1, line: 7 },
      { extension: "toc", gained: false, places: 1, line: 5 },
    ],
    other: null,
  });
});

test("a table two flavors read with different rules but draw alike is no place, and is not named beside one that is", () => {
  // All reads tables by MultiMarkdown's rules and GitHub by its own, and only Margin's own line marks on the cells differ.
  const table = "| a | b |\n| - | - |\n| 1 | 2 |\n";
  expect(compareFlavors(table, "all", "github")).toEqual({ places: 0, line: undefined, changes: [], other: null });
  expect(compareFlavors(`${table}\n==x==\n`, "all", "github")).toEqual({ places: 1, line: 5, changes: [{ extension: "highlight", gained: false, places: 1, line: 5 }], other: null });
});

test("a feature named in both passes has its places in the note's order", () => {
  // Line 1 is an alert and a callout, which All reads either way. Line 4 has a title, which only a callout takes.
  expect(compareFlavors("> [!tip]\n> b\n\n> [!note] T\n> c\n", "all", "commonmark").changes).toEqual([
    { extension: "githubAlerts", gained: false, places: 1, line: 1 },
    { extension: "callouts", gained: false, places: 2, line: 1 },
  ]);
  // Line 1 is explained by its highlight, so the second look is only at line 4.
  expect(compareFlavors("> [!tip]\n> ==a==\n\n> [!note]\n> b\n", "all", "commonmark").changes).toEqual([
    { extension: "githubAlerts", gained: false, places: 1, line: 4 },
    { extension: "callouts", gained: false, places: 1, line: 4 },
    { extension: "highlight", gained: false, places: 1, line: 1 },
  ]);
});

test("a feature counts each place it is used, and the first line is the first of them", () => {
  const text = "one ==a==\n\ntwo\n\nthree ==b== and [[c]]\n\nfour ==d==\n";
  expect(compareFlavors(text, "all", "github")).toEqual({
    places: 3,
    line: 1,
    changes: [
      { extension: "wikilinks", gained: false, places: 1, line: 5 },
      { extension: "highlight", gained: false, places: 3, line: 1 },
    ],
    other: null,
  });
});

test("a difference no one feature explains is counted as another difference", () => {
  // Both flavors read raw HTML, and GitHub alone writes a title tag out as text.
  expect(compareFlavors("<title>x</title>\n\ntext\n", "commonmark", "github")).toEqual({ places: 1, line: 1, changes: [], other: { places: 1, line: 1 } });
});

const plain = ({ text, detail, to, line, usable }: FlavorRow) => ({ text, detail, to, line, usable });

test("every flavor against itself finds nothing in the showcase note, and so does a pair that reads a note alike", () => {
  const showcase = readFileSync("../tools/shot-notes/Showcase.md", "utf8");
  for (const profile of profileNames) expect(compareFlavors(showcase, profile, profile), profile).toEqual({ places: 0, line: undefined, changes: [], other: null });
  expect(compareFlavors("plain words\n\n- a list\n", "commonmark", "all")).toEqual({ places: 0, line: undefined, changes: [], other: null });
});

test("the list has a row for each other flavor with its count, its first line, and whether the note can be set to it", () => {
  expect(flavorRows(note, "all").map(plain)).toEqual([
    { text: "CommonMark", detail: "4 places in this note read differently. The first is on line 1.", to: "commonmark", line: 1, usable: false },
    { text: "GitHub", detail: "2 places in this note read differently. The first is on line 3.", to: "github", line: 3, usable: true },
    { text: "Obsidian", detail: "1 place in this note reads differently. It is on line 10.", to: "obsidian", line: 10, usable: true },
    { text: "Pandoc", detail: "2 places in this note read differently. The first is on line 3.", to: "pandoc", line: 3, usable: true },
    { text: "MultiMarkdown", detail: "3 places in this note read differently. The first is on line 3.", to: "multimarkdown", line: 3, usable: true },
  ]);
  expect(flavorRows("plain words\n", "github").map(({ text, detail }) => [text, detail])).toEqual([
    ["CommonMark", "Reads this note as GitHub does."],
    ["Obsidian", "Reads this note as GitHub does."],
    ["Pandoc", "Reads this note as GitHub does."],
    ["MultiMarkdown", "Reads this note as GitHub does."],
    ["All", "Reads this note as GitHub does."],
  ]);
});

test("a note with TOML front matter cannot be set to a flavor from the list, and one over the limit is not compared", () => {
  expect(flavorRows("+++\ntitle = \"a\"\n+++\n\ntext\n", "all").map(({ usable }) => usable)).toEqual([false, false, false, false, false]);
  expect(flavorRows("---\ntitle: a\n---\n\ntext\n", "all").map(({ usable }) => usable)).toEqual([false, true, true, true, true]);
  expect(longest).toBe(100000);
  expect(flavorRows("a".repeat(100000), "all").length).toBe(5);
  expect(flavorRows("a".repeat(100001), "all")).toEqual([]);
});

test("under a flavor's row each feature has a line with its count, its first line and which side reads it", () => {
  expect(featureLines(note, "all", "commonmark")).toEqual([
    "Task lists: 1 place, on line 8. CommonMark does not read it.",
    "Callouts, foldable: 1 place, on line 5. CommonMark does not read it.",
    "Wikilinks and embeds: 1 place, on line 3. CommonMark does not read it.",
    "Highlight: 1 place, on line 3. CommonMark does not read it.",
    "Heading anchors: 1 place, on line 1. CommonMark does not read it.",
  ]);
  expect(featureLines(note, "all", "obsidian")).toEqual(["Hard line breaks on single newline: 1 place, on line 10. Obsidian reads it and All does not."]);
  expect(featureLines("one ==a==\n\ntwo ==b==\n", "all", "github")).toEqual(["Highlight: 2 places, from line 1. GitHub does not read it."]);
  expect(featureLines("<title>x</title>\n\ntext\n", "commonmark", "github")).toEqual(["Other differences: 1 place, on line 1."]);
  expect(featureLines("plain words\n", "all", "github")).toEqual([]);
});
