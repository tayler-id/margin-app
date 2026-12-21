import { describe, expect, test } from "vitest";
import { below, firstWords, titleLanding, titleLine } from "./landing";

describe("titleLine", () => {
  test.each([
    ["A title", "A title"],
    ["# A title", "A title"],
    ["### A title", "A title"],
    ['"A title"', "A title"],
    ["“A title.”", "A title"],
    ["**A title**", "A title"],
    ["\n\nFirst line\nSecond line\n", "First line"],
    ["Is it done?", "Is it done?"],
    ["Plan: the next year", "Plan: the next year"],
    ["   ", ""],
  ])("%j reads %j", (reply, title) => {
    expect(titleLine(reply)).toBe(title);
  });
});

describe("titleLanding", () => {
  const applied = (doc: string, reply: string) => {
    const { from, to, frame } = titleLanding(doc);
    return doc.slice(0, from) + frame(reply) + doc.slice(to);
  };

  test.each([
    ["# Old\n\nBody\n", "# New\n\nBody\n"],
    ["Body\n", "# New\n\nBody\n"],
    ["\n\n# Old\n", "\n\n# New\n"],
    ["## Not a title\n", "# New\n\n## Not a title\n"],
    ["#hashtag\n", "# New\n\n#hashtag\n"],
    ["---\na: 1\n---\n# Old\n", "---\na: 1\n---\n# New\n"],
    ["---\na: 1\n---\n\nBody\n", "---\na: 1\n---\n\n# New\n\nBody\n"],
    ["+++\na = 1\n+++\nBody\n", "+++\na = 1\n+++\n# New\n\nBody\n"],
    ["---\nnever closed\n", "# New\n\n---\nnever closed\n"],
    ["", "# New\n\n"],
  ])("%j becomes %j", (doc, result) => {
    expect(applied(doc, "New")).toBe(result);
  });
});

describe("below", () => {
  const applied = (doc: string, at: number) => {
    const { from, to, frame } = below(doc, at);
    return doc.slice(0, from) + frame("New") + doc.slice(to);
  };

  test.each([
    ["the end of a note", "one two", 7, "one two\n\nNew"],
    ["the end of a note with its newline", "one two\n", 7, "one two\n\nNew\n"],
    ["a blank line after", "one\n\ntwo\n", 3, "one\n\nNew\n\ntwo\n"],
    ["a selection that stops inside a line", "one two three\n\nnext\n", 3, "one two three\n\nNew\n\nnext\n"],
    ["a selection that takes its newline", "one\ntwo\n", 4, "one\n\nNew\n\ntwo\n"],
    ["a line right after", "one\ntwo\n", 3, "one\n\nNew\n\ntwo\n"],
    // A note opens with its caret at the top, which is inside the front matter when it has one.
    ["a caret at the top of a note with front matter", "---\nconnection: probe\n---\n# Title\n", 0, "---\nconnection: probe\n---\n\nNew\n\n# Title\n"],
    ["a caret on a line of the front matter", "---\nconnection: probe\n---\n\nText\n", 10, "---\nconnection: probe\n---\n\nNew\n\nText\n"],
    ["a caret on the front matter's closing line", "---\na: 1\n---\n", 11, "---\na: 1\n---\n\nNew\n"],
  ])("%s", (_name, doc, at, result) => {
    expect(applied(doc, at)).toBe(result);
  });
});

describe("firstWords", () => {
  test("stops after the word, keeping the spacing before it", () => {
    expect(firstWords("one  two\n\nthree four", 3)).toBe("one  two\n\nthree");
  });

  test("a shorter text comes back whole", () => {
    expect(firstWords("one two\n", 3)).toBe("one two\n");
  });
});
