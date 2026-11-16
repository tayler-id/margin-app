import { expect, test } from "vitest";
import { evaluate, type Env, type LineResult } from "./evaluate";
import { examplesOf, expected } from "./fixtures";

const shown = (result: LineResult | undefined) => (result === undefined ? "" : result.kind === "none" ? (result.reason ?? "") : result.shown);
const us: Env = { locale: "en_US", format: { notation: true } };
const run = (lines: readonly string[]) => evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], us).map(shown);

test.each(examplesOf("M14.18").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const))("M14.18 fixture: %s", (_name, example) => {
  expect(run(example.lines.map(([line]) => line))).toEqual(example.lines.map(expected));
});

test("as fraction reduces, keeps a sign and leaves a whole number whole, and a repeating decimal finds its fraction", () => {
  expect(run(["0.75 as fraction", "1/3 as fraction", "-0.25 as fraction", "2 as fraction", "150% to fraction"])).toEqual(["3/4", "1/3", "-1/4", "2", "3/2"]);
});

test("a fraction stands in for a percent in of, on and off, and a plain number does not", () => {
  expect(run(["1/4 off $100", "1/2 on 10", "3/4 of 200", "2 of 600"])).toEqual(["$75.00", "15", "150", ""]);
});

test("rounding to an ordinal writes the count of that part, with whole units first, as Soulver's woodworking rows do", () => {
  expect(run(["3.192 to nearest 32nd", "7.3 to nearest 4th", "1.26 rounded to nearest 2nd", "0.01 to nearest 16th"])).toEqual(["3 6/32", "7 1/4", "1 1/2", "0"]);
});

test("odds keep the count asked for", () => {
  expect(run(["5% is 2 in what", "25% is 1 in what"])).toEqual(["2/40", "1/4"]);
});

// Soulver 3's changelog: "Added support for unit expressions with a fractional value, like 1 1/2
// pounds". A third has no exact decimal, so it reached the unit as a bracket and read as nothing, and
// a lone 1/3 cup divided 1 by 3 cups (issue #9).
test("a fraction before a unit is that much of the unit, thirds too, and a price per unit or of stays as it was (issue #9)", () => {
  expect(run(["1 1/3 cups", "1/3 cup", "1 1/3 cups in ml", "1/2 hour in minutes", "$10/2 kg", "2/3 of 600", "10/4 hours", "1/3"])).toEqual([
    "1.33 cup",
    "0.33 cup",
    "315.45 ml",
    "30 minutes",
    "$5.00/kg",
    "400",
    "2.5/hour",
    "0.3333333333",
  ]);
});

test("a fraction character reads as its value, alone and after a whole number, never dropped (issue #7)", () => {
  expect(run(["1½ * 2", "½ + ¼", "¾ of 200", "2⅓ * 3"])).toEqual(["3", "0.75", "150", "7"]);
});

test("a mixed number is a whole number and a fraction, as Soulver reads 1 1/2 pounds (issue #9)", () => {
  expect(run(["1 1/2 + 1", "2 3/4 * 4", "1 1/2 pounds in kg"])).toEqual(["2.5", "11", "0.68 kg"]);
});
