import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { breakRows, explainHard, lineEndsOf, ruleLine } from "./line-ends";
import { editorLanguage } from "./syntax";

const note = (text: string): EditorState => EditorState.create({ doc: text, extensions: [editorLanguage("all")] });
const ends = (text: string) => lineEndsOf(note(text));

test("two or more spaces before a line's end inside a paragraph are a hard break, and so is a backslash", () => {
  expect(ends("one  \ntwo")).toEqual([{ kind: "hard", by: "spaces", line: 1, from: 3, to: 5 }]);
  expect(ends("one    \ntwo")).toEqual([{ kind: "hard", by: "spaces", line: 1, from: 3, to: 7 }]);
  expect(ends("one\\\ntwo")).toEqual([{ kind: "hard", by: "backslash", line: 1, from: 3, to: 4 }]);
});

test("lines of one paragraph with nothing at their ends are a run of soft breaks", () => {
  expect(ends("one\ntwo\nthree")).toEqual([{ kind: "soft", line: 1, last: 3, from: 3, to: 3 }]);
  expect(ends("one\n\ntwo")).toEqual([]);
  expect(ends("one \ntwo")).toEqual([{ kind: "soft", line: 1, last: 2, from: 4, to: 4 }]);
});

test("a hard break ends one run of joined lines and the next starts after it", () => {
  expect(ends("a\nb  \nc\nd")).toEqual([
    { kind: "hard", by: "spaces", line: 2, from: 3, to: 5 },
    { kind: "soft", line: 1, last: 2, from: 1, to: 1 },
    { kind: "soft", line: 3, last: 4, from: 7, to: 7 },
  ]);
  expect(ends("a  \nb\\\nc")).toEqual([
    { kind: "hard", by: "spaces", line: 1, from: 1, to: 3 },
    { kind: "hard", by: "backslash", line: 2, from: 5, to: 6 },
  ]);
});

test("two or more spaces that end a paragraph, a heading or the note make no break and are spare", () => {
  expect(ends("one  \n\ntwo")).toEqual([{ kind: "spare", line: 1, from: 3, to: 5 }]);
  expect(ends("# Title  \ntext")).toEqual([{ kind: "spare", line: 1, from: 7, to: 9 }]);
  expect(ends("one\ntwo  ")).toEqual([
    { kind: "soft", line: 1, last: 2, from: 3, to: 3 },
    { kind: "spare", line: 2, from: 7, to: 9 },
  ]);
});

test("one space at a line's end, a tab, and a line of spaces alone are none of these", () => {
  expect(ends("one \n\ntwo")).toEqual([]);
  expect(ends("one\t\t\n\ntwo")).toEqual([]);
  expect(ends("one\n   \ntwo")).toEqual([]);
});

test("in a quote and in a list item the line ends are read the same way", () => {
  expect(ends("> one  \n> two")).toEqual([{ kind: "hard", by: "spaces", line: 1, from: 5, to: 7 }]);
  expect(ends("> one\n> two")).toEqual([{ kind: "soft", line: 1, last: 2, from: 5, to: 5 }]);
  expect(ends("> one\ntwo")).toEqual([{ kind: "soft", line: 1, last: 2, from: 5, to: 5 }]);
  expect(ends("- one  \n  two")).toEqual([{ kind: "hard", by: "spaces", line: 1, from: 5, to: 7 }]);
  expect(ends("- one\n  two\n- three")).toEqual([{ kind: "soft", line: 1, last: 2, from: 5, to: 5 }]);
});

test("code, math, HTML and the front matter are left out", () => {
  expect(ends("```\none  \ntwo\n```")).toEqual([]);
  expect(ends("```md\none  \ntwo\n```")).toEqual([]);
  expect(ends("```markdown\none\ntwo\n```")).toEqual([]);
  expect(ends("    one  \n    two")).toEqual([]);
  expect(ends("---\ntitle: a  \nmore: b\n---\n\ntext")).toEqual([]);
  expect(ends("<div>\none  \ntwo\n</div>")).toEqual([]);
  expect(ends("$$\na  \nb\n$$")).toEqual([]);
  expect(ends("%%\none  \ntwo\n%%")).toEqual([]);
  expect(ends("<!--\none  \ntwo\n-->")).toEqual([]);
  expect(ends("text\n\n```\none  \n```\n\nlast  ")).toEqual([{ kind: "spare", line: 7, from: 25, to: 27 }]);
});

test("the explanation names what makes the break and what the note would do without it", () => {
  expect(explainHard("spaces", false)).toEqual({
    word: "Hard break",
    title: "A new line starts after this one",
    why: "Two or more spaces at a line's end make the break. Without them this line and the next join into one.",
  });
  expect(explainHard("backslash", false)).toEqual({
    word: "Hard break",
    title: "A new line starts after this one",
    why: "The backslash at the line's end makes the break. Without it this line and the next join into one.",
  });
  expect(explainHard("spaces", true).why).toBe(
    "Two or more spaces at a line's end make the break. This note's flavor starts a new line at each Return anyway, and the spaces keep the break in flavors that do not.",
  );
  expect(explainHard("backslash", true).why).toBe(
    "The backslash at the line's end makes the break. This note's flavor starts a new line at each Return anyway, and the backslash keeps the break in flavors that do not.",
  );
});

const mixed = "one  \ntwo\n\nthree\nfour\nfive\n\nsix\\\nseven  \n";
const shown = (everyReturnBreaks: boolean) => breakRows(note(mixed), everyReturnBreaks).map(({ lead, text, detail, group }) => ({ lead, text, detail, group }));

test("the list has a row for each hard break, each run of joined lines and each line of spare spaces, in that order", () => {
  expect(shown(false)).toEqual([
    { lead: "Line 1", text: "one", detail: "The spaces at its end make a hard break. A new line starts after it.", group: "Hard breaks" },
    { lead: "Line 8", text: "six\\", detail: "The backslash at its end makes a hard break. A new line starts after it.", group: "Hard breaks" },
    { lead: "Lines 4 to 6", text: "three", detail: "The preview joins these 3 lines into one.", group: "Soft breaks" },
    { lead: "Line 9", text: "seven", detail: "The spaces at its end make no break. A break needs another line of the same paragraph after it.", group: "Spaces that do nothing" },
  ]);
});

test("in a flavor where each Return breaks, a run of joined lines says so", () => {
  expect(shown(true)[2]).toEqual({
    lead: "Lines 4 to 6",
    text: "three",
    detail: "This note's flavor starts a new line at each Return. Other flavors join these 3 lines into one.",
    group: "Soft breaks",
  });
});

test("each row holds the place it goes to", () => {
  expect(breakRows(note(mixed), false).map(({ end }) => [end.from, end.to])).toEqual([
    [3, 5],
    [31, 32],
    [16, 16],
    [38, 40],
  ]);
});

test("the list's last line says what one Return does in the note's flavor", () => {
  expect(ruleLine(false)).toBe("One Return alone starts no new line here. Two spaces or a backslash before it do, and a blank line starts a paragraph.");
  expect(ruleLine(true)).toBe("In this note's flavor each Return starts a new line.");
});
