import { expect, test } from "vitest";
import { evaluate, type Env, type LineResult } from "./evaluate";
import { examplesOf, expected } from "./fixtures";

const shown = (result: LineResult | undefined) => (result === undefined ? "" : result.kind === "none" ? (result.reason ?? "") : result.shown);
const run = (lines: readonly string[], random?: () => number) =>
  evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], { locale: "en_US", format: { notation: true }, ...(random === undefined ? {} : { random }) } satisfies Env).map(shown);

test.each(examplesOf("M14.20").map(({ example }) => [example.lines.map(([line]) => line).join(" / "), example] as const))("M14.20 fixture: %s", (_name, example) => {
  const draw = example.draw ?? 0;
  expect(run(example.lines.map(([line]) => line), () => draw)).toEqual(example.lines.map(expected));
});

test("a fixed draw at either end gives the range's ends, and bounds written backwards still hold", () => {
  expect(run(["random number between 1 and 10", "random number between 10 and 1"], () => 0)).toEqual(["1", "1"]);
  expect(run(["random number between 1 and 10", "random number between 0 and 1"], () => 0.999999)).toEqual(["10", "0.999999"]);
  expect(run(["random number between 0.5 and 4.5"], () => 0.3)).toEqual(["1.7"]);
});

test("a thousand real draws stay in range, whole between whole bounds, and reach every whole number", () => {
  const whole = run(Array.from({ length: 1000 }, () => "random number between 1 and 10")).map(Number);
  expect(whole.every((n) => Number.isInteger(n) && n >= 1 && n <= 10)).toBe(true);
  expect(new Set(whole).size).toBe(10);
  const parts = run(Array.from({ length: 1000 }, () => "random number between 0 and 1")).map(Number);
  expect(parts.every((n) => n >= 0 && n < 1)).toBe(true);
  expect(parts.filter((n) => !Number.isInteger(n)).length).toBeGreaterThan(990);
});
