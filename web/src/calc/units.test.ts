import { expect, test } from "vitest";
import { evaluate, type Env, type LineResult } from "./evaluate";
import { examplesOf, expected } from "./fixtures";

const env: Env = { locale: "en_US", format: { notation: true } };
const shown = (result: LineResult | undefined) => (result === undefined || result.kind === "none" ? "" : result.shown);
const answers = (lines: readonly string[]) => evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], env).map(shown);

test.each(examplesOf("M14.8").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const))("M14.8 fixture: %s", (_name, example) => {
  expect(answers(example.lines.map(([line]) => line))).toEqual(example.lines.map(expected));
});

test("areas and volumes take sq, square, cu and cubic before a length", () => {
  expect(answers(["20 sq cm in sq mm", "11 sqm", "2 square km in hectares", "20 cu cm in ml", "1 cubic m in liters"])).toEqual(["2,000 mm²", "11 m²", "200 ha", "20 ml", "1,000 L"]);
});

test("weights, temperatures with their offsets, and speeds convert", () => {
  expect(answers(["1 kg in lb", "16 oz in pounds", "100 °C in °F", "0 °F in °C", "300 K in celsius", "100 km/h in mph"])).toEqual(["2.2 lb", "1 lb", "212 °F", "-17.78 °C", "26.85 °C", "62.14 mph"]);
});

test("data counts 1,000 for kB and 1,024 for KiB, with b for bits and B for bytes", () => {
  expect(answers(["1 GB in MB", "1 GiB in MiB", "1 B in b", "3 GB", "1,500 kB in MB"])).toEqual(["1,000 MB", "1,024 MiB", "8 b", "3 GB", "1.5 MB"]);
});

test("time units read in full, and a month is a twelfth of a 365.2425-day year", () => {
  expect(answers(["1 week in days", "90 minutes in hours", "1 hour", "1 month in days", "2 h"])).toEqual(["7 days", "1.5 hours", "1 hour", "30.44 days", "2 hours"]);
});

test("amounts of different kinds do not add, and a unit Margin does not know is prose", () => {
  expect(answers(["5 km + 3 kg", "5 km in kg", "3 apples + 2"])).toEqual(["", "", "5"]);
});

test("a unit over one of its own kind is a plain number, and at 326 ppi holds for its line alone", () => {
  expect(answers(["12 km / 4 km", "1 hour / 15 min", "1 cm in px at 326 ppi", "1 cm in px"])).toEqual(["3", "4", "128.35 px", "37.8 px"]);
});
