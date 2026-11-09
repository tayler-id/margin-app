import { expect, test } from "vitest";
import { evaluate, type Env, type LineResult } from "./evaluate";
import { examplesOf } from "./fixtures";

const env: Env = { locale: "en_US", format: { notation: true } };
const shown = (result: LineResult | undefined) => (result?.kind === "answer" ? result.shown : "");
const answers = (lines: readonly string[]) => evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], env).map(shown);

test.each(examplesOf("M14.5").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const))("M14.5 fixture: %s", (_name, example) => {
  expect(answers(example.lines.map(([line]) => line))).toEqual(example.lines.map(([, answer]) => answer));
});

test("a heading shows nothing, even with numbers in it", () => {
  expect(answers(["# Total 5", "## 3 + 4", "#"])).toEqual(["", "", ""]);
});

test("a label needs a colon and a space, so a clock time is no label", () => {
  expect(answers(["Rent: 1,850", "Line 1: $10", "14:45", "at 14:45 sharp", "Rent:1,850"])).toEqual(["1,850", "$10.00", "", "", "1,850"]);
});

test("everything after // is a comment", () => {
  expect(answers(["5 + 5 // 3", "// 5", "5 + 5 //"])).toEqual(["10", "", "10"]);
});

test("quoted text and a parenthesis that holds a word are skipped, and a parenthesis of arithmetic is not", () => {
  expect(answers(['Model "227" costs $275', "(2 + 3) * 4", "6 (3)", "sqrt(16)", "(3 times 4) + 1", "5 (five apples)"])).toEqual(["$275.00", "20", "18", "4", "13", "5"]);
});

test("prose words and stray marks drop away, and a leading word that starts no expression is skipped", () => {
  expect(answers(["Buy milk", "rent 1,850", "is 5", "add 3 then", "Rent • 1,850"])).toEqual(["", "1,850", "5", "3", "1,850"]);
});

// A function or an opening parenthesis is part of the expression, so it is never dropped to find a shorter one.
test("a line whose expression fails shows nothing rather than a shorter answer", () => {
  expect(answers(["sqrt(-4)", "(2", "2 2", "3 +"])).toEqual(["", "", "", ""]);
});
