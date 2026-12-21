import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { basesDoc } from "./bases-doc";
import { baseSyntax } from "./syntax";

const file = join(import.meta.dirname, "..", "..", "..", "docs", "bases.md");

// `make bases-doc` runs this file with MARGIN_WRITE_BASES_DOC=1 to write the doc. Everywhere else,
// make check included, it fails when the doc on disk differs from what syntax.ts says.
test("docs/bases.md is what syntax.ts generates", () => {
  if (process.env.MARGIN_WRITE_BASES_DOC === "1") writeFileSync(file, basesDoc());
  let onDisk = "";
  try {
    onDisk = readFileSync(file, "utf8");
  } catch {
    throw new Error("docs/bases.md is missing; run make bases-doc");
  }
  expect(onDisk, "docs/bases.md is stale; run make bases-doc").toBe(basesDoc());
});

test("the doc lists what Margin reads and what it keeps without reading", () => {
  const doc = basesDoc();
  expect(doc.split("\n")[0]).toBe("# Bases");
  expect(doc).toContain("| Where | Syntax | Margin | What happens |");
  expect(doc).toContain('| Test | `file.hasTag("work")` | Reads | A note holds the tag, in its front matter or its text. |');
  expect(doc).toContain("| Base | `formulas` | Keeps | Stays in the file as written, and the view shows it as Not supported. |");
  expect(doc.includes(String.fromCodePoint(0x2014)), "the doc holds no em dash").toBe(false);
});

test("every row says what happens, and the table holds both kinds", () => {
  expect(baseSyntax.filter(({ effect }) => effect.trim() === "").map(({ syntax }) => syntax)).toEqual([]);
  expect(new Set(baseSyntax.map(({ margin }) => margin))).toEqual(new Set(["reads", "keeps"]));
});

test("SPEC's Notes database section points at the doc", async () => {
  const spec = (await import("../../../docs/SPEC.md?raw")).default;
  const section = spec.split("### Notes database")[1]?.split("\n### ")[0] ?? "";
  expect(section).toContain("`docs/bases.md`");
  expect(spec).not.toContain("a tag database");
});
