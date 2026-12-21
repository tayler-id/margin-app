import { expect, test } from "vitest";
import { evaluate, type Env, type LineResult } from "./evaluate";
import { examplesOf, expected } from "./fixtures";

const shown = (result: LineResult | undefined) => (result === undefined ? "" : result.kind === "none" ? (result.reason ?? "") : result.shown);
const us: Env = { locale: "en_US", format: { notation: true } };
const run = (lines: readonly string[]) => evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], us).map(shown);

test.each(examplesOf("M14.11").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const))("M14.11 fixture: %s", (_name, example) => {
  expect(run(example.lines.map(([line]) => line))).toEqual(example.lines.map(expected));
});

test("ISO codes before or after an amount, common lowercase codes, names and signs make money", () => {
  expect(run(["50 CHF", "EUR 50", "5 usd", "10 dollars", "3 euros", "1000 yen", "US$5", "12 SEK"])).toEqual(["CHF 50.00", "€50.00", "$5.00", "$10.00", "€3.00", "¥1,000", "$5.00", "SEK 12.00"]);
  expect(run(["2 million EUR", "C$5", "₹100", "5 €"])).toEqual(["€2,000,000.00", "CAD 5.00", "₹100.00", "€5.00"]);
});

test("a capitalized word that is a rare code stays a word before a number", () => {
  expect(run(["TOP 10", "ALL 3 + 4", "rub 2 coats of wax"])).toEqual(["10", "7", "2"]);
});

test("a rate line names its currency in capitals or as a common code, so a lowercase word stays a variable", () => {
  expect(run(["TOP = 0.5 EUR", "10 TOP in EUR", "top = 5 EUR", "top + 1 EUR"])).toEqual(["€0.50", "€5.00", "€5", "€6.00"]);
});

test("a rate on the line reads either way round, wins over the note's, and holds for that line alone", () => {
  expect(run(["50 EUR in USD at 0.8 EUR/USD", "EUR = 1.09 USD", "50 EUR in USD at 1.20 USD/EUR", "50 EUR in USD", "20 EUR to USD at 1.5 USD per EUR"])).toEqual(["$62.50", "$1.09", "$60.00", "$54.50", "$30.00"]);
  expect(run(["50 EUR in USD at 1.20 USD/EUR", "50 EUR in USD"])).toEqual(["$60.00", "no EUR rate"]);
});

test("a sum of two currencies converts into the left one, both ways round from one rate", () => {
  expect(run(["EUR = 1.10 USD", "€5 + $3.30", "$3.30 + €5", "€5 + $3 in USD"])).toEqual(["$1.10", "€8.00", "$8.80", "$8.50"]);
  expect(run(["€5 + $3"])).toEqual(["no USD rate"]);
});

test("a later rate line replaces an earlier one written the other way round", () => {
  expect(run(["EUR = 1.09 USD", "100 EUR in USD", "USD = 0.8 EUR", "100 EUR in USD"])).toEqual(["$1.09", "$109.00", "€0.80", "$125.00"]);
});

test("two rates to a shared currency give a cross rate", () => {
  expect(run(["EUR = 1.10 USD", "GBP = 1.25 USD", "100 GBP in EUR", "100 EUR in GBP"])).toEqual(["$1.10", "$1.25", "€113.64", "£88.00"]);
});

test("a rate line is a declaration, so a total leaves it out, and `---` keeps it", () => {
  expect(run(["EUR = 1.10 USD", "$5", "€10 in USD", "total", "---", "€20 in USD"])).toEqual(["$1.10", "$5.00", "$11.00", "$16.00", "", "$22.00"]);
});
