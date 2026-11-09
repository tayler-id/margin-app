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

// Friday 10 September 2021 in Sydney, as the calendar page's relative rows fit.
const september: CalcSettings = { now: "2021-09-10T12:00:00+10:00", zone: "Australia/Sydney", locale: "en_AU" };

test.each(examplesOf("M14.9").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const))("M14.9 fixture: %s", (_name, example) => {
  expect(answers(example.lines.map(([line]) => line), example)).toEqual(example.lines.map(expected));
});

test("relative days and holidays read from the clock", () => {
  expect(answers(["tomorrow", "Christmas", "days until Christmas", "next Monday", "today"], september)).toEqual(["11 September", "25 December", "106 days", "13 September", "10 September"]);
});

test("a month added to the end of a month lands on the last day, and a leap day plus a year on 28 February", () => {
  expect(answers(["March 31 + 1 month", "Feb 29 2024 + 1 year", "October 31 - 1 month"], september)).toEqual(["30 April", "28 February 2025", "30 September"]);
});

test("the region decides the order of a written date and of a numeric one", () => {
  const us: CalcSettings = { now: "2021-09-10T12:00:00-04:00", zone: "America/New_York", locale: "en_US" };
  expect(answers(["June 12 + 3 weeks", "12/02/1988 + 32 years", "2/3/2021"], us)).toEqual(["July 3", "December 2, 2020", "February 3"]);
  expect(answers(["2/3/2021"], september)).toEqual(["2 March"]);
});

test("a number beside a month word that makes no date stays a number, and dec still means decimal", () => {
  expect(answers(["20% as dec", "may 5 + 1", "3 + 4"], september)).toEqual(["0.2", "", "7"]);
});

test("next names the weekday after today even when today is that day, and Easter falls by the computus", () => {
  expect(answers(["next Friday", "Easter 2024", "Easter 2025", "Easter 2026"], september)).toEqual(["17 September", "31 March 2024", "20 April 2025", "5 April 2026"]);
});
