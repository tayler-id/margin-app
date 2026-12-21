import { expect, test } from "vitest";
import { evaluate, run as runOf, type Env, type LineResult } from "./evaluate";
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

test("a place's clock a later edit leaves alone reads the clock of the edit, as a whole new evaluation does", () => {
  const scopes = [{ from: 0, to: 4, kind: "fence" as const }];
  const at = (iso: string): Env => ({ locale: "en_US", format: { notation: true }, now: Date.parse(iso), zone: "UTC" });
  const first = runOf(["time in Chicago", "now", "1", "2"], scopes, at("2025-01-15T12:00:00Z"));
  const edited = ["time in Chicago", "now", "1", "3"];
  for (const iso of ["2025-01-15T15:00:00Z", "2025-01-15T12:01:00Z"]) {
    const shownBy = (results: readonly LineResult[]) => results.map(shown);
    const full = shownBy(runOf(edited, scopes, at(iso)).results);
    expect(shownBy(runOf(edited, scopes, at(iso), { run: first, from: 3 }).results), iso).toEqual(full);
  }
  expect(runOf(edited, scopes, at("2025-01-15T15:00:00Z"), { run: first, from: 3 }).results.map(shown)[0]).toBe("9:00 am");
});
