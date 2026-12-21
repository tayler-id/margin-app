import { expect, test } from "vitest";
import { evaluate, type Env, type LineResult } from "./evaluate";
import { examplesOf, expected } from "./fixtures";

const env: Env = { locale: "en_US", format: { notation: true } };
const shown = (result: LineResult | undefined) => (result?.kind === "answer" ? result.shown : "");
const answers = (lines: readonly string[]) => evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], env).map(shown);

test.each(examplesOf("M14.5").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const))("M14.5 fixture: %s", (_name, example) => {
  expect(answers(example.lines.map(([line]) => line))).toEqual(example.lines.map(expected));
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

test("a unit word after prose is prose too, so `for the week` keeps the amount, while a unit after a number, `in`, `a` or `per` still reads", () => {
  expect(answers(["Groceries $420 for the week", "$30 for the day", "rent this month $1,850", "$99 per week", "seconds in a day", "$19 for breakfast", "5 km", "$420 for this week", "$420 for the week + $30", "ran 5 km this week", "ran 5 km for the week"])).toEqual(["$420.00", "$30.00", "$1,850.00", "$99.00/week", "86,400 seconds", "$19.00", "5 km", "$420.00", "$450.00", "5 km", "5 km"]);
});

test("a comma in prose is prose, and a sentence that reads one still does", () => {
  expect(answers(["heating, water, internet and parking come to 1850 + 420", "rent, food: $1,850 + $420", "if 20 is 30%, what is 60%", "$5 + $3, roughly"])).toEqual(["2,270", "$2,270.00", "40", "$8.00"]);
});
