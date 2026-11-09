import { expect, test } from "vitest";
import { calcOf } from "../flavors/front-matter";
import { scopesOf } from "./scope";

const note = (...lines: string[]) => lines.join("\n");
const scopes = (text: string) => scopesOf(text, calcOf(text));

test("a calc fence in a plain note is a scope of its lines between the fences", () => {
  expect(scopes(note("# Budget", "Some prose 12", "```calc", "rent = 1,850", "food = 400", "```", "After 3"))).toEqual([{ from: 3, to: 5, kind: "fence" }]);
});

test("a plain note with only other fences has no scope", () => {
  expect(scopes(note("---", "calc: false", "---", "```js", "let x = 2", "```", "1 + 2"))).toEqual([]);
});

test("calc: true makes the note one scope from the line after its front matter", () => {
  expect(scopes(note("---", "calc: true", "---", "rent = 1,850", "food = 400"))).toEqual([{ from: 3, to: 5, kind: "note" }]);
  expect(scopes(note("+++", "calc = true", "+++", "1 + 2"))).toEqual([{ from: 3, to: 4, kind: "note" }]);
});

test("another fence inside a calc note is left out, fence lines included", () => {
  expect(scopes(note("---", "calc: true", "---", "a = 1", "```js", "let x = 2", "```", "b = 3"))).toEqual([
    { from: 3, to: 4, kind: "note" },
    { from: 7, to: 8, kind: "note" },
  ]);
});

test("a table inside a calc note is left out until the blank line after it", () => {
  expect(scopes(note("---", "calc: true", "---", "total = 5", "| item | cost |", "| --- | --- |", "| rent | 1,850 |", "", "after = 2"))).toEqual([
    { from: 3, to: 4, kind: "note" },
    { from: 7, to: 9, kind: "note" },
  ]);
});

test("an HTML block inside a calc note is left out until the blank line after it", () => {
  expect(scopes(note("---", "calc: true", "---", "<div>", "  42", "</div>", "", "x = 1"))).toEqual([{ from: 6, to: 8, kind: "note" }]);
});

test("a calc fence inside a calc note is a fence scope of its own", () => {
  expect(scopes(note("---", "calc: true", "---", "a = 2", "```calc", "b = 3", "```", "c = 4"))).toEqual([
    { from: 3, to: 4, kind: "note" },
    { from: 5, to: 6, kind: "fence" },
    { from: 7, to: 8, kind: "note" },
  ]);
});

test("a tilde calc fence left open runs to the end, and a shorter fence inside it does not close it", () => {
  expect(scopes(note("Intro", "~~~~calc", "1 + 2", "~~~", "3 + 4"))).toEqual([{ from: 2, to: 5, kind: "fence" }]);
});

test("calcOf reads only a true calc key", () => {
  expect([note("---", "calc: true", "---"), note("---", "calc: yes", "---"), note("---", "calc: false", "---"), "calc: true", note("+++", "calc = true", "+++")].map(calcOf)).toEqual([true, false, false, false, true]);
});
