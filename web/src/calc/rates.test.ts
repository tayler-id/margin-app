import { expect, test } from "vitest";
import { evaluate, type Env, type LineResult } from "./evaluate";
import { examplesOf, expected } from "./fixtures";

const env: Env = { locale: "en_US", format: { notation: true } };
const shown = (result: LineResult | undefined) => (result === undefined || result.kind === "none" ? "" : result.shown);
const answers = (lines: readonly string[]) => evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], env).map(shown);

test.each(examplesOf("M14.8b").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const))("M14.8b fixture: %s", (_name, example) => {
  expect(answers(example.lines.map(([line]) => line))).toEqual(example.lines.map(expected));
});

test("a rate times its period cancels, and a speed times a time is a length", () => {
  expect(answers(["60 km/h × 2 hours", "$15/hour * 8 hours", "2 hours * 60 km/h", "$12 per day for 3 weeks"])).toEqual(["120 km", "$120.00", "120 km", "$252.00"]);
});

test("at multiplies a time by a rate and divides an amount by one", () => {
  expect(answers(["90 minutes at $40/hour", "$100 at $25/hour", "120 km at 60 km/h"])).toEqual(["$60.00", "4 hours", "2 hours"]);
});

test("transfer time picks the largest whole time unit", () => {
  expect(answers(["time to download 600 MB at 10 MB/s", "time to copy 1 TB at 100 MB/s"])).toEqual(["1 minute", "2.78 hours"]);
});

test("a rate keeps its period through a sum, and pace reads minutes and seconds", () => {
  expect(answers(["$7/day + $7/day", "21 km in 1 hour 45 min", "a lot of things per week"])).toEqual(["$14.00/day", "05:00/km", ""]);
});

test("per after an amount with a unit, a money rate after a time, and a rate built after at", () => {
  expect(answers(["3 hours per day", "2 hours * $30/hour", "10 hours at 2 * $15/hour"])).toEqual(["3 hours/day", "$60.00", "$300.00"]);
});
