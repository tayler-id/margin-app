import { expect, test } from "vitest";
import { continuationPrefix, expandSnippet } from "./expand";
import { parseSnippet } from "./parse";

const values = { TITLE: "Plan", DATE: "2026-11-12", TIME: "09:30", CLIPBOARD: "copied" };
const expand = (body: string, prefix = "") => expandSnippet(parseSnippet(body), values, prefix);

test("text and defaults print in order, and the stops list by number with $0 last", () => {
  expect(expand("$0[${1:text}](${2:url})")).toEqual({
    text: "[text](url)",
    stops: [
      { index: 1, ranges: [{ from: 1, to: 5 }] },
      { index: 2, ranges: [{ from: 7, to: 10 }] },
      { index: 0, ranges: [{ from: 0, to: 0 }] },
    ],
  });
});

test("with no $0 the last stop is the end of the snippet", () => {
  expect(expand("![${1:alt}](${2:path})")).toEqual({
    text: "![alt](path)",
    stops: [
      { index: 1, ranges: [{ from: 2, to: 5 }] },
      { index: 2, ranges: [{ from: 7, to: 11 }] },
      { index: 0, ranges: [{ from: 12, to: 12 }] },
    ],
  });
  expect(expand("plain")).toEqual({ text: "plain", stops: [{ index: 0, ranges: [{ from: 5, to: 5 }] }] });
});

test("stops go by number, not by place", () => {
  expect(expand("${2:b} ${1:a}").stops).toEqual([
    { index: 1, ranges: [{ from: 2, to: 3 }] },
    { index: 2, ranges: [{ from: 0, to: 1 }] },
    { index: 0, ranges: [{ from: 3, to: 3 }] },
  ]);
});

test("every place a field's number appears prints the first default given for it", () => {
  expect(expand("<${1:kbd}>$0</$1>")).toEqual({
    text: "<kbd></kbd>",
    stops: [
      {
        index: 1,
        ranges: [
          { from: 1, to: 4 },
          { from: 7, to: 10 },
        ],
      },
      { index: 0, ranges: [{ from: 5, to: 5 }] },
    ],
  });
  expect(expand("$1 = ${1:x}; ${1:y}").text).toBe("x = x; x");
});

test("a field's choices come with its stop, wherever they are written", () => {
  expect(expand("$1 ${1|a,b|}")).toEqual({
    text: "a a",
    stops: [
      {
        index: 1,
        ranges: [
          { from: 0, to: 1 },
          { from: 2, to: 3 },
        ],
        choices: ["a", "b"],
      },
      { index: 0, ranges: [{ from: 3, to: 3 }] },
    ],
  });
});

test("variables print their values", () => {
  expect(expand("# $TITLE\n\n$DATE $TIME $CLIPBOARD")).toEqual({ text: "# Plan\n\n2026-11-12 09:30 copied", stops: [{ index: 0, ranges: [{ from: 31, to: 31 }] }] });
});

test("each line after the first starts with the prefix, and the stops move with it", () => {
  expect(expand("<details>\n<summary>${1:Summary}</summary>\n\n$0\n</details>", "  ")).toEqual({
    text: "<details>\n  <summary>Summary</summary>\n  \n  \n  </details>",
    stops: [
      { index: 1, ranges: [{ from: 21, to: 28 }] },
      { index: 0, ranges: [{ from: 44, to: 44 }] },
    ],
  });
  expect(expandSnippet(parseSnippet("$CLIPBOARD!"), { ...values, CLIPBOARD: "one\ntwo" }, "> ").text).toBe("one\n> two!");
});

test("every line end prints as \\n, in a value, a default and the body's own text, so a stop is where its text is", () => {
  expect(expandSnippet(parseSnippet("$CLIPBOARD ${1:x}"), { ...values, CLIPBOARD: "a\r\nb\rc" })).toEqual({
    text: "a\nb\nc x",
    stops: [
      { index: 1, ranges: [{ from: 6, to: 7 }] },
      { index: 0, ranges: [{ from: 7, to: 7 }] },
    ],
  });
  expect(expand("one\r\n${1:two\r\nthree} $1").text).toBe("one\ntwo\nthree two\nthree");
  expect(expandSnippet(parseSnippet("- $CLIPBOARD"), { ...values, CLIPBOARD: "a\r\nb" }, "  ").text).toBe("- a\n  b");
});

test("the prefix keeps a line's indent and quote marks and turns its list marker into spaces", () => {
  expect(continuationPrefix("")).toBe("");
  expect(continuationPrefix("word ")).toBe("");
  expect(continuationPrefix("  ")).toBe("  ");
  expect(continuationPrefix("- ")).toBe("  ");
  expect(continuationPrefix("  * item ")).toBe("    ");
  expect(continuationPrefix("1. ")).toBe("   ");
  expect(continuationPrefix("10) ")).toBe("    ");
  expect(continuationPrefix("> ")).toBe("> ");
  expect(continuationPrefix(">")).toBe(">");
  expect(continuationPrefix("> - ")).toBe(">   ");
  expect(continuationPrefix("- [ ] task ")).toBe("  ");
  expect(continuationPrefix("-not a list")).toBe("");
});
