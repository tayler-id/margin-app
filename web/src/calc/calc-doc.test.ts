import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { calcDoc } from "./calc-doc";
import { calcRows, calcTopics } from "./fixtures";

const file = join(import.meta.dirname, "..", "..", "..", "docs", "calc.md");

// `make calc-doc` runs this file with MARGIN_WRITE_CALC_DOC=1 to write the doc. Everywhere else,
// make check included, it fails when the doc on disk differs from what fixtures.ts says.
test("docs/calc.md is what fixtures.ts generates", () => {
  if (process.env.MARGIN_WRITE_CALC_DOC === "1") writeFileSync(file, calcDoc());
  let onDisk = "";
  try {
    onDisk = readFileSync(file, "utf8");
  } catch {
    throw new Error("docs/calc.md is missing; run make calc-doc");
  }
  expect(onDisk, "docs/calc.md is stale; run make calc-doc").toBe(calcDoc());
});

test("the doc shows each example in the reference apps' own layout, with its box and source", () => {
  const doc = calcDoc();
  expect(doc.split("\n")[0]).toBe("# Calculations");
  expect(doc).toContain("## Operators\n\nFrom <https://documentation.soulver.app/syntax-reference/general/operators.md>.\n\nBox M14.4.\n\n```text\n30 plus 20                   | 50\n3,000 minus 12               | 2,988\n");
  expect(doc).toContain("```text\n// 1 + 2 |\n1 + 2    | 3\n```");
  expect(doc).toContain("Box M14.9, with the clock at 2019-12-15T12:00:00+11:00 in Australia/Sydney and the en_AU region.");
  expect(doc).toContain("| `100 EUR in USD` | Answers with the rate on the day the page was written, which no build's snapshot matches. |");
  expect(doc).toContain("Box M14.20, with answers worked out from the operation each row names, as the page shows none, with every random draw at 0.5.");
  expect(doc).toContain("Box M14.4, with answers worked out from the operation each row names, as the page shows none.\n\n```text\n8 times 9         | 72\n");
  expect(doc).toContain("- `seconds in a day` answers 86,400 seconds in Margin where the page shows 86,400 s. Margin names time units in full");
  expect(doc.includes(String.fromCodePoint(0x2014)), "the doc holds no em dash").toBe(false);
});

test("the table holds 307 rows, and the first 120, which M14.2 measures, hold two date rows and no currency conversion", () => {
  const rows = calcRows();
  expect(rows.length).toBe(307);
  expect(new Set(rows.slice(0, 120).map(({ box }) => box))).toEqual(new Set(["M14.3", "M14.4", "M14.5", "M14.6", "M14.7", "M14.8", "M14.8b", "M14.9", "M14.9b", "M14.10"]));
  expect(rows.slice(0, 120).filter(({ box }) => box === "M14.9" || box === "M14.9b").map(({ line }) => line)).toEqual(["June 12 + 3 weeks", "7:45am - 4:20pm"]);
});

test("no row is blank, padded or repeated within its topic", () => {
  for (const { topic, examples } of calcTopics) {
    const lines = examples.flatMap((example) => example.lines.map(([line]) => line));
    expect(lines.filter((line) => line.trim() !== line || line === ""), topic).toEqual([]);
    expect(new Set(lines).size, topic).toBe(lines.length);
    expect(examples.flatMap((example) => example.lines.map(([, answer]) => answer)).filter((answer) => answer.trim() !== answer), topic).toEqual([]);
  }
});

test("SPEC's Math in notes section points at the doc, and the one problem includes working something out", async () => {
  const spec = (await import("../../../docs/SPEC.md?raw")).default;
  const section = spec.split("### Math in notes")[1]?.split("\n### ")[0] ?? "";
  expect(section).toContain("`docs/calc.md`");
  expect(spec).toContain("A feature that does not make finding, writing, reading or working something out in a note faster does not ship.");
});
