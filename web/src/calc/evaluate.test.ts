import { describe, expect, test } from "vitest";
import { evaluate, type Env, type LineResult } from "./evaluate";
import { calcTopics, type CalcBox } from "./fixtures";

const env: Env = { locale: "en_US", format: { notation: true } };
const shown = (result: LineResult | undefined) => (result?.kind === "answer" ? result.shown : "");

/** Every fixture example a box makes pass, typed into one calc fence. */
export function boxRows(box: CalcBox) {
  return calcTopics.flatMap(({ topic, examples }) => examples.filter((example) => example.box === box).map((example) => ({ topic, example })));
}

describe("M14.4 fixture rows answer what the page shows", () => {
  test.each(boxRows("M14.4").map(({ topic, example }) => [example.lines.map(([line]) => line).join(" / "), topic, example] as const))("%s", (_name, _topic, example) => {
    const lines = example.lines.map(([line]) => line);
    const results = evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], env);
    expect(results.map(shown)).toEqual(example.lines.map(([, answer]) => answer));
  });
});

test("only lines inside a scope are read", () => {
  const results = evaluate(["1 + 1", "2 + 2", "3 + 3"], [{ from: 1, to: 2, kind: "fence" }], env);
  expect(results.map(shown)).toEqual(["", "4", ""]);
});

test("a line Margin cannot read shows no answer, and the lines around it still do", () => {
  const results = evaluate(["2 + 2", "2 +", "unknownword 3", "sqrt(-4)", "1 / 0", "2 2", "3 * 3"], [{ from: 0, to: 7, kind: "fence" }], env);
  expect(results.map(shown)).toEqual(["4", "", "", "", "", "", "9"]);
});

test("decimal arithmetic stays exact where a float would drift", () => {
  const results = evaluate(["0.1 + 0.2", "1.1 * 1.1", "1 / 3", "2 / 3", "10 - 9.99", "0.3 - 0.1"], [{ from: 0, to: 6, kind: "fence" }], env);
  expect(results.map(shown)).toEqual(["0.3", "1.21", "0.3333333333", "0.6666666667", "0.01", "0.2"]);
});

test("a minus sign negates once, and a power groups from the right", () => {
  const lines = ["-3 + 5", "2 * -3", "-(2 + 3)", "--4", "2 ^ 3 ^ 2", "2 ** 3"];
  expect(evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], env).map(shown)).toEqual(["2", "-6", "-5", "4", "512", "8"]);
});

test("whole numbers past 2^53 stay exact, which float arithmetic cannot do", () => {
  const plain: Env = { locale: "en_US", format: { notation: false } };
  const lines = ["9007199254740993 + 1", "123456789012345678 * 10"];
  expect(evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], plain).map(shown)).toEqual(["9,007,199,254,740,994", "1,234,567,890,123,456,780"]);
});

test("scales multiply by their power of ten, with money's own letters after a currency sign", () => {
  const plain: Env = { locale: "en_US", format: { notation: false } };
  const lines = ["3 million", "1.5 billion", "2.5k", "2M", "$4K", "$5m", "$7B", "$9bn", "$2.5 + $1", "$19.999"];
  expect(evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], plain).map(shown)).toEqual([
    "3,000,000",
    "1,500,000,000",
    "2,500",
    "2,000,000",
    "$4,000.00",
    "$5,000,000.00",
    "$7,000,000,000.00",
    "$9,000,000,000.00",
    "$3.50",
    "$20.00",
  ]);
});

test("a half rounds up, in round and at the tenth decimal place", () => {
  const lines = ["round 2.5", "round 3.45", "0.12345678905", "0.12345678904"];
  expect(evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], env).map(shown)).toEqual(["3", "3", "0.1234567891", "0.123456789"]);
});
