import { expect, test } from "vitest";
import { evaluate, type Env, type LineResult } from "./evaluate";
import { examplesOf, expected } from "./fixtures";

const env: Env = { locale: "en_US", format: { notation: true } };
const shown = (result: LineResult | undefined) => (result === undefined || result.kind === "none" ? "" : result.shown);
const answers = (lines: readonly string[]) => evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], env).map(shown);

test.each(examplesOf("M14.7").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const))("M14.7 fixture: %s", (_name, example) => {
  expect(answers(example.lines.map(([line]) => line))).toEqual(example.lines.map(expected));
});

test("Numi's value-by-percent sentences find the whole from its part", () => {
  expect(answers(["5% of what is $6", "5% on what is $6", "5% off what is $6", "5% of what is 6"])).toEqual(["$120.00", "$5.71", "$6.32", "120"]);
});

// Soulver: "when multiplying a percentage by a number, the answer will always be a number".
test("percent is a value of its own, written as % or percent, held by a name and shown with its sign", () => {
  expect(answers(["5 percent of 200", "rate = 7.5%", "rate * 2", "1000 + rate", "12.5%", "rate + 2.5%"])).toEqual(["10", "7.5%", "0.15", "1,075", "12.5%", "10%"]);
});

test("a percent takes a share or a change, and a plain number with a percent counts as a fraction of one", () => {
  expect(answers(["$80 - 25%", "25% off $80", "150% of 4", "1/4 as %", "10% / 2", "10% / 20%"])).toEqual(["$60.00", "$60.00", "6", "25%", "5%", "0.5"]);
});

test("two percents multiply to a percent, and a name changes by a percent", () => {
  expect(answers(["10% * 50%", "price = $100", "price -= 10%", "price += 5%"])).toEqual(["5%", "$100", "$90", "$94.5"]);
});

test("as % of reads with a or without it, and what % of x is y asks the same (issues #8, #9)", () => {
  expect(answers(["50 as % of 200", "50 as a % of 200", "what % of 200 is 50"])).toEqual(["25%", "25%", "25%"]);
});
