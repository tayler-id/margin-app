import { expect, test } from "vitest";
import { parseSnippet } from "./parse";

test("a body with no field is one text part", () => {
  expect(parseSnippet("plain *text*")).toEqual([{ kind: "text", text: "plain *text*" }]);
  expect(parseSnippet("")).toEqual([]);
});

test("$1 and ${1} are fields with no default", () => {
  expect(parseSnippet("a $1 b ${2} c$0")).toEqual([
    { kind: "text", text: "a " },
    { kind: "field", index: 1, default: "" },
    { kind: "text", text: " b " },
    { kind: "field", index: 2, default: "" },
    { kind: "text", text: " c" },
    { kind: "field", index: 0, default: "" },
  ]);
  expect(parseSnippet("$12")).toEqual([{ kind: "field", index: 12, default: "" }]);
});

test("${1:text} holds its default", () => {
  expect(parseSnippet("[${1:text}](${2:url})")).toEqual([
    { kind: "text", text: "[" },
    { kind: "field", index: 1, default: "text" },
    { kind: "text", text: "](" },
    { kind: "field", index: 2, default: "url" },
    { kind: "text", text: ")" },
  ]);
  expect(parseSnippet("${1:}")).toEqual([{ kind: "field", index: 1, default: "" }]);
});

test("${1|a,b|} holds its choices and starts on the first", () => {
  expect(parseSnippet("<${1|kbd,mark|}>")).toEqual([
    { kind: "text", text: "<" },
    { kind: "field", index: 1, default: "kbd", choices: ["kbd", "mark"] },
    { kind: "text", text: ">" },
  ]);
  expect(parseSnippet("${2|NO ACTION,SET NULL|}")).toEqual([{ kind: "field", index: 2, default: "NO ACTION", choices: ["NO ACTION", "SET NULL"] }]);
});

test("the four variables parse bare and in braces", () => {
  expect(parseSnippet("$TITLE on ${DATE} at $TIME: $CLIPBOARD")).toEqual([
    { kind: "variable", name: "TITLE" },
    { kind: "text", text: " on " },
    { kind: "variable", name: "DATE" },
    { kind: "text", text: " at " },
    { kind: "variable", name: "TIME" },
    { kind: "text", text: ": " },
    { kind: "variable", name: "CLIPBOARD" },
  ]);
});

test("a name that is not a variable stays as typed", () => {
  expect(parseSnippet("$PATH and ${HOME}, $title, $TITLES")).toEqual([{ kind: "text", text: "$PATH and ${HOME}, $title, $TITLES" }]);
});

test("a backslash keeps $, } and itself as text, and any other backslash stays", () => {
  expect(parseSnippet("\\$1 costs \\\\ and ${1:a\\}b}")).toEqual([
    { kind: "text", text: "$1 costs \\ and " },
    { kind: "field", index: 1, default: "a}b" },
  ]);
  expect(parseSnippet("\\frac{a}{b} \\* \\")).toEqual([{ kind: "text", text: "\\frac{a}{b} \\* \\" }]);
});

test("a choice keeps an escaped comma and bar", () => {
  expect(parseSnippet("${1|a\\,b,c\\|d|}")).toEqual([{ kind: "field", index: 1, default: "a,b", choices: ["a,b", "c|d"] }]);
});

test("an empty choice is left out, and a field with no choice left stays as typed", () => {
  expect(parseSnippet("${1|a,,b|}")).toEqual([{ kind: "field", index: 1, default: "a", choices: ["a", "b"] }]);
  expect(parseSnippet("${1|,b|}")).toEqual([{ kind: "field", index: 1, default: "b", choices: ["b"] }]);
  expect(parseSnippet("${1||}")).toEqual([{ kind: "text", text: "${1||}" }]);
  expect(parseSnippet("${1|,|} x")).toEqual([{ kind: "text", text: "${1|,|} x" }]);
});

test("a field that never closes stays as typed", () => {
  expect(parseSnippet("${1:abc")).toEqual([{ kind: "text", text: "${1:abc" }]);
  expect(parseSnippet("${1|a,b}")).toEqual([{ kind: "text", text: "${1|a,b}" }]);
  expect(parseSnippet("${1|a|b}")).toEqual([{ kind: "text", text: "${1|a|b}" }]);
  expect(parseSnippet("${} and ${1x} cost $")).toEqual([{ kind: "text", text: "${} and ${1x} cost $" }]);
});

test("a default is text, so a field written inside one is not a field", () => {
  expect(parseSnippet("${1:a $2 b}")).toEqual([{ kind: "field", index: 1, default: "a $2 b" }]);
  expect(parseSnippet("${1:${2:x}}")).toEqual([
    { kind: "field", index: 1, default: "${2:x" },
    { kind: "text", text: "}" },
  ]);
});
