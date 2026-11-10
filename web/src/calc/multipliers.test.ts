import { expect, test } from "vitest";
import { evaluate, type Env, type LineResult } from "./evaluate";
import { examplesOf, expected } from "./fixtures";

const shown = (result: LineResult | undefined) => (result === undefined ? "" : result.kind === "none" ? (result.reason ?? "") : result.shown);
const us: Env = { locale: "en_US", format: { notation: true } };
const run = (lines: readonly string[]) => evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], us).map(shown);

test.each(examplesOf("M14.19").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const))("M14.19 fixture: %s", (_name, example) => {
  expect(run(example.lines.map(([line]) => line))).toEqual(example.lines.map(expected));
});

test("multiple and multiplier read as x does, and a percent becomes its multiplier", () => {
  expect(run(["50% as multiple", "150% as x", "$30 as x of $10", "3 as multiple on 2"])).toEqual(["0.5x", "1.5x", "3x", "0.5x"]);
});
