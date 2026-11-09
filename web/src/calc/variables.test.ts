import { expect, test } from "vitest";
import { evaluate, type Env, type LineResult } from "./evaluate";
import { examplesOf } from "./fixtures";
import type { Scope } from "./scope";

const env: Env = { locale: "en_US", format: { notation: true } };
const shown = (result: LineResult | undefined) => (result?.kind === "none" || result === undefined ? "" : result.shown);
const fence = (lines: readonly string[]): Scope[] => [{ from: 0, to: lines.length, kind: "fence" }];
const answers = (lines: readonly string[], scopes = fence(lines)) => evaluate(lines, scopes, env).map(shown);

test.each(examplesOf("M14.6").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const))("M14.6 fixture: %s", (_name, example) => {
  expect(answers(example.lines.map(([line]) => line))).toEqual(example.lines.map(([, answer]) => answer));
});

test("a declaration is its own kind of result, and += and -= change what it holds", () => {
  const lines = ["total cost = 10", "total cost += 5", "total cost -= 3", "total cost * 2"];
  const results = evaluate(lines, fence(lines), env);
  expect(results.map(shown)).toEqual(["10", "15", "12", "24"]);
  expect(results[0]).toMatchObject({ kind: "assign", name: "total cost" });
  expect(results[3]?.kind).toBe("answer");
});

test("a name works only below its declaration, and --- forgets every name", () => {
  expect(answers(["rent * 2", "rent = 100", "rent * 2", "---", "rent * 2"])).toEqual(["", "100", "200", "", ""]);
  expect(answers(["n += 1"])).toEqual([""]);
});

test("names flow from one scope to the next, top to bottom", () => {
  const lines = ["```calc", "a = 2", "```", "Prose between.", "```calc", "a * 3", "```"];
  expect(answers(lines, [{ from: 1, to: 2, kind: "fence" }, { from: 5, to: 6, kind: "fence" }])).toEqual(["", "2", "", "", "", "6", ""]);
});

test("sum, total, average, avg and subtotal stop at a blank line, a heading, --- or an earlier total", () => {
  expect(answers(["1", "2", "sum", "4", "total"])).toEqual(["1", "2", "3", "4", "4"]);
  expect(answers(["1", "", "2", "Sum"])).toEqual(["1", "", "2", "2"]);
  expect(answers(["# A", "5", "## B", "6", "subtotal"])).toEqual(["", "5", "", "6", "6"]);
  expect(answers(["9", "---", "2", "4", "avg"])).toEqual(["9", "", "2", "4", "3"]);
  expect(answers(["2", "a note", "4", "average"])).toEqual(["2", "", "4", "3"]);
  expect(answers(["sum"])).toEqual([""]);
});

test("a total says which lines it read", () => {
  const lines = ["1", "", "2", "x = 3", "sum"];
  expect(evaluate(lines, fence(lines), env)[4]).toMatchObject({ kind: "aggregate", op: "sum", over: [2, 3], shown: "5" });
});

test("prev reads the line above, and says so", () => {
  const lines = ["5", "prev * 2", "prev + 1", "", "prev"];
  const results = evaluate(lines, fence(lines), env);
  expect(results.map(shown)).toEqual(["5", "10", "11", "", ""]);
  expect(results[1]).toMatchObject({ kind: "answer", uses: [0] });
  expect(answers(["prev"])).toEqual([""]);
});

test("a line that starts with an operator continues the line above, and a list marker does not", () => {
  expect(answers(["10", "/ 2", "× 3", "^ 2", "*2"])).toEqual(["10", "5", "15", "225", "450"]);
  expect(answers(["10", "- 5", "+ 1"])).toEqual(["10", "5", "1"]);
  expect(answers(["/ 2"])).toEqual([""]);
});
