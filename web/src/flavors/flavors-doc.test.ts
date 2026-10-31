import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { flavorsDoc } from "./flavors-doc";

const file = join(import.meta.dirname, "..", "..", "..", "docs", "flavors.md");

// `make flavors-doc` runs this file with MARGIN_WRITE_FLAVORS_DOC=1 to write the doc. Everywhere
// else, make check included, it fails when the doc on disk differs from what profiles.ts says.
test("docs/flavors.md is what profiles.ts generates", () => {
  if (process.env.MARGIN_WRITE_FLAVORS_DOC === "1") writeFileSync(file, flavorsDoc());
  let onDisk = "";
  try {
    onDisk = readFileSync(file, "utf8");
  } catch {
    throw new Error("docs/flavors.md is missing; run make flavors-doc");
  }
  expect(onDisk, "docs/flavors.md is stale; run make flavors-doc").toBe(flavorsDoc());
});

test("the doc lists every profile, every extension row and what is not supported", () => {
  const doc = flavorsDoc();
  expect(doc.split("\n")[0]).toBe("# Markdown flavors");
  expect(doc).toContain("| Extension | Syntax | Source | CommonMark | GitHub | Obsidian | Pandoc | MultiMarkdown | All |");
  expect(doc).toContain("| Single-tilde strikethrough | `~x~` | Margin rule |  | yes |  |  |  | yes |");
  expect(doc).toContain("| Wikilinks and embeds | `[[Note]]`, `[[Note\\|alias]]`, `[[Note#Heading]]`, `![[image.png]]` | Margin rule |  |  | yes |  |  | yes |");
  expect(doc).toContain("| Pandoc citations and cross-references | Plain text | They need a bibliography and a numbering pass over the whole document. |");
  expect(doc.includes(String.fromCodePoint(0x2014)), "the doc holds no em dash").toBe(false);
});
