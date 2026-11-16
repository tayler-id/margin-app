import { expect, test } from "vitest";
import { evaluate, type Env, type LineResult } from "./evaluate";

// The owner asked on 2026-11-15 how a line such as "what is the square root of 50000" is read. The
// root sign read as no character at all, so √50000 answered 50,000. It reads as sqrt, and ∛ as cbrt,
// as the words and the functions already do.

const shown = (result: LineResult | undefined) => (result === undefined ? "" : result.kind === "none" ? (result.reason ?? "") : result.shown);
const us: Env = { locale: "en_US", format: { notation: true } };
const run = (lines: readonly string[]) => evaluate(lines, [{ from: 0, to: lines.length, kind: "fence" }], us).map(shown);

test("a root sign reads as its function, before a number or a bracket, and the words and functions agree", () => {
  expect(run(["√50000", "√(16)", "√ 81", "∛27", "2 * √9", "what is the square root of 50000", "sqrt 50000"])).toEqual([
    "223.60679775",
    "4",
    "9",
    "3",
    "6",
    "223.60679775",
    "223.60679775",
  ]);
});
