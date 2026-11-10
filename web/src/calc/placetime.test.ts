import { expect, test } from "vitest";
import { evaluate, type Env, type LineResult } from "./evaluate";
import { examplesOf, expected, type CalcSettings } from "./fixtures";

const shown = (result: LineResult | undefined) => (result === undefined ? "" : result.kind === "none" ? (result.reason ?? "") : result.shown);
const envOf = (settings: CalcSettings, locale = settings.locale ?? "en_US"): Env => ({
  locale,
  format: { notation: true },
  ...(settings.now === undefined ? {} : { now: Date.parse(settings.now) }),
  ...(settings.zone === undefined ? {} : { zone: settings.zone }),
});
const run = (lines: readonly string[], env: Env) => evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], env).map(shown);
const sydneyNoon: CalcSettings = { now: "2025-01-15T12:00:00+11:00", zone: "Australia/Sydney", locale: "en_AU" };

test.each(examplesOf("M14.21").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const))("M14.21 fixture: %s", (_name, example) => {
  expect(run(example.lines.map(([line]) => line), envOf(example))).toEqual(example.lines.map(expected));
});

test("the other ways to ask read the same, an unknown place answers nothing, and a 24-hour region writes 24-hour time", () => {
  expect(run(["what time is it in Tokyo", "now in Tokyo", "Time in London?", "time in Atlantis"], envOf(sydneyNoon))).toEqual(["10:00 am", "10:00 am", "1:00 am", ""]);
  expect(run(["time in Chicago"], envOf(sydneyNoon, "de_DE"))).toEqual(["19:00"]);
});
