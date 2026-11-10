import { expect, test } from "vitest";
import type { Snapshot } from "./currencies";
import { evaluate, type Env, type LineResult } from "./evaluate";

const shown = (result: LineResult | undefined) => (result === undefined ? "" : result.kind === "none" ? (result.reason ?? "") : result.shown);
const snapshot: Snapshot = { date: "2026-11-06", base: "EUR", rates: { USD: "1.08" } };
const env: Env = { locale: "en_US", format: { notation: true }, rates: snapshot };
const answers = (lines: readonly string[], with_: Env = env) => evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], with_).map(shown);

test("a number past the range a double holds answers from its own digits", () => {
  expect(answers(["1e400", "10 ^ 400", "fact(200)", "-1e400", "2 ^ 1023 * 2", "1e400 in sci", "1e400 to nearest 16th", "2^100"])).toEqual([
    "1e400",
    "1e400",
    "7.887e374",
    "-1e400",
    "1.798e308",
    "1e400",
    `10${",000".repeat(133)}`,
    "1.268e30",
  ]);
  expect(answers(["1e400"], { ...env, format: { notation: false } })).toEqual([`10${",000".repeat(133)}`]);
  expect(answers(["999950", "999,950,000", "3406000000", "-3406000000"])).toEqual(["999,950", "999,950,000", "3.406G", "-3.406G"]);
  // A rounding that carries reaches the next power of ten, and `in sci` keeps ten digits, small numbers too.
  expect(answers(["99996 * 10^25", "999.96k", "123456789 in sci", "0.0123 in sci", "-0.0123 in sci"])).toEqual(["1e30", "1M", "1.23456789e8", "1.23e-2", "-1.23e-2"]);
});

test("C, F, degC, degF, ºC and ºF read as Soulver's unit reference lists them", () => {
  expect(answers(["0 C in F", "100 F in C", "20 degC in degF", "68 degF in degC", "20 ºC in ºF", "20 ºc in ºf", "-40 C in F", "300 K in C"])).toEqual([
    "32 °F",
    "37.78 °C",
    "68 °F",
    "20 °C",
    "68 °F",
    "68 °F",
    "-40 °F",
    "26.85 °C",
  ]);
  expect(answers(["C = 5", "C * 2"])).toEqual(["5", "10"]);
  expect(answers(["Plan C $500", "Vitamin C 500 mg", "Grade F 3 + 4", "0xFF + 1"])).toEqual(["$500.00", "500 mg", "7", "256"]);
});

test("money below zero writes its sign before the symbol", () => {
  expect(answers(["$5 - $10", "-5 EUR", "-$1,500.50 * 1", "5 CHF - 10 CHF", "-$3.5M", "cost = -$5", "-$20/hour * 2"])).toEqual([
    "-$5.00",
    "-€5.00",
    "-$1,500.50",
    "-CHF 5.00",
    "-$3.5M",
    "-$5",
    "-$40.00/hour",
  ]);
});

test("a rate below zero after at, or an exchange rate of zero on the line, is no rate", () => {
  expect(answers(["$500 at $20/hour", "3 hours at $20/hour", "3 hours at $0/hour", "50 EUR in USD at -1", "3 hours at -$20/hour", "$500 at -$20/hour", "$500 at 0"])).toEqual([
    "25 hours",
    "$60.00",
    "$0.00",
    "",
    "",
    "",
    "",
  ]);
  expect(answers(["50 EUR in USD at 1.1 USD/EUR", "50 EUR in USD at 0 USD/EUR", "50 EUR in USD at 0 USD per EUR"])).toEqual(["$55.00", "", ""]);
});
