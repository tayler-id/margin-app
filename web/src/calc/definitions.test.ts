import { expect, test } from "vitest";
import { evaluate, type Env, type LineResult } from "./evaluate";
import { examplesOf, expected } from "./fixtures";

const shown = (result: LineResult | undefined) => (result === undefined ? "" : result.kind === "none" ? (result.reason ?? "") : result.shown);
const run = (lines: readonly string[], definitions?: string) =>
  evaluate(lines, [{ from: 0, to: lines.length, kind: "note" }], { locale: "en_US", format: { notation: true }, ...(definitions === undefined ? {} : { definitions }) } satisfies Env).map(shown);

test.each(examplesOf("M14.13").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const))("M14.13 fixture: %s", (_name, example) => {
  expect(run(example.lines.map(([line]) => line), example.definitions)).toEqual(example.lines.map(expected));
});

test("a unit defined in the note itself works below it, in the singular and the plural, and its line shows no answer", () => {
  expect(run(["1 sprint = 2 weeks", "3 sprints in days", "1 sprint in hours", "40 days in sprints"])).toEqual(["", "42 days", "336 hours", "2.86 sprints"]);
});

test("the definitions note's variables and rates survive a `---`, which forgets the note's own", () => {
  expect(run(["discount = 20%", "---", "$550 - discount", "€10 in USD"], "discount = 10%\nEUR = 1.10 USD")).toEqual(["20%", "", "$495.00", "$11.00"]);
});

test("the definitions note is read as a calc note, so its prose, headings and comments are fine, and a line it cannot read is skipped", () => {
  expect(run(["fee * 2"], "# Shared values\nThe fee we charge // per visit\nfee = $40\nnonsense ! here")).toEqual(["$80.00"]);
});

test("plurals follow English endings, and two new kinds of unit do not add", () => {
  expect(run(["1 berry = 5 g", "20 g in berries", "1 box = 2 kg", "4 kg in boxes", "operation = new unit", "widget = new unit", "3 operations + 2 widgets", "3 operations + 2 operations"])).toEqual(["", "4 berries", "", "2 boxes", "", "", "", "5 operations"]);
});

test("`+=` changes a value the definitions note declared, for the lines below", () => {
  expect(run(["budget += $20", "budget * 2"], "budget = $100")).toEqual(["$120", "$240.00"]);
});
