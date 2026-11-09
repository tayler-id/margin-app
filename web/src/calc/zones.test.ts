import { expect, test } from "vitest";
import { evaluate, type Env, type LineResult } from "./evaluate";
import { examplesOf, expected, type CalcSettings } from "./fixtures";

const shown = (result: LineResult | undefined) => (result === undefined || result.kind === "none" ? "" : result.shown);
const envOf = (settings: CalcSettings): Env => ({
  locale: settings.locale ?? "en_US",
  format: { notation: true },
  ...(settings.now === undefined ? {} : { now: Date.parse(settings.now) }),
  ...(settings.zone === undefined ? {} : { zone: settings.zone }),
});
const answers = (lines: readonly string[], settings: CalcSettings) => evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], envOf(settings)).map(shown);

test.each(examplesOf("M14.9b").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const))("M14.9b fixture: %s", (_name, example) => {
  expect(answers(example.lines.map(([line]) => line), example)).toEqual(example.lines.map(expected));
});

const winter: CalcSettings = { now: "2025-01-15T12:00:00+11:00", zone: "Australia/Sydney", locale: "en_AU" };

test("a clock time with no place is the Mac's, and converts to a city, an airport or an offset", () => {
  expect(answers(["9am in London", "12pm New York to Tokyo", "5:15pm HKT in UTC", "8am Berlin to GMT-5"], winter)).toEqual(["14 January at 10:00 pm", "15 January at 2:00 am", "9:15 am", "2:00 am"]);
});

test("a time that lands on another day says which day", () => {
  expect(answers(["11pm Sydney in London", "1am London in Sydney"], winter)).toEqual(["12:00 pm", "12:00 pm"]);
  expect(answers(["9am Sydney in Los Angeles"], winter)).toEqual(["14 January at 2:00 pm"]);
});

test("two clock times make the time between them, and a place Margin does not know is no answer", () => {
  expect(answers(["9:00am - 5:30pm", "6pm - 6am", "6pm in Atlantis"], winter)).toEqual(["8 hours 30 minutes", "12 hours", ""]);
});

test("a clock read on the night daylight time starts lands on the right instant", () => {
  const change: CalcSettings = { now: "2025-10-05T12:00:00+11:00", zone: "Australia/Sydney", locale: "en_AU" };
  expect(answers(["1:30am Sydney in UTC", "4am Sydney in UTC"], change)).toEqual(["4 October at 3:30 pm", "4 October at 5:00 pm"]);
});

test("a place is a zone only beside a time, so prose that names one keeps its answer", () => {
  expect(answers(["flight to Paris $500", "Paris trip 3 nights at $120/night"], winter)).toEqual(["$500.00", ""]);
});
