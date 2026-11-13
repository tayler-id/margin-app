import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { abbrevDoc } from "./abbrev-doc";
import { abbrevFaults, abbrevFixtures } from "./abbrev-fixtures";

const file = join(import.meta.dirname, "..", "..", "..", "docs", "schema-abbreviations.md");

// `make schema-doc` runs this file with MARGIN_WRITE_SCHEMA_DOC=1 to write the doc. Everywhere
// else, make check included, it fails when the doc on disk differs from what the fixtures say.
test("docs/schema-abbreviations.md is what the fixtures generate", () => {
  if (process.env.MARGIN_WRITE_SCHEMA_DOC === "1") writeFileSync(file, abbrevDoc());
  let onDisk = "";
  try {
    onDisk = readFileSync(file, "utf8");
  } catch {
    throw new Error("docs/schema-abbreviations.md is missing; run make schema-doc");
  }
  expect(onDisk, "docs/schema-abbreviations.md is stale; run make schema-doc").toBe(abbrevDoc());
});

test("the doc holds the grammar, every rule with its abbreviation and its SQL, and every refusal with its place", () => {
  const doc = abbrevDoc();
  expect(doc.split("\n")[0]).toBe("# Schema abbreviations");
  expect(doc).toContain("table:name>item+item+...");
  expect(doc).toContain("In a sql block, Tab puts the table's SQL in place of the abbreviation the caret is in, and one undo brings the abbreviation back.");
  expect(doc).toContain("a dotted line under the abbreviation starts at the character below, counting from 1.");
  expect(doc).toContain("modifier  .pk  .required  .unique  .index  .ref(table)  .ref(table.column)");
  for (const { rule, abbreviation, sql } of abbrevFixtures) expect(doc, abbreviation).toContain(`${rule}\n\n\`\`\`text\n${abbreviation}\n\`\`\`\n\n\`\`\`sql\n${sql}\n\`\`\`\n`);
  expect(doc).toContain("| `table:users>id:uuid.primary` | No modifier is named primary. The modifiers are pk, required, unique, index and ref. | 21 |");
  expect(doc.split("\n").filter((line) => line.startsWith("| `")).length).toBe(abbrevFaults.length);
  expect(doc).toContain("With no file a primary key is `pk_{table}`, a foreign key `fk_{table}_{column}`, a unique constraint `uq_{table}_{column}` and an index `idx_{table}_{column}`.");
  expect(doc.includes(String.fromCodePoint(0x2014)), "the doc holds no em dash").toBe(false);
});
