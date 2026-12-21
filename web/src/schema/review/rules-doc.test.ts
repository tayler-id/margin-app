import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { reviewFixtures } from "./fixtures";
import { reviewRules } from "./index";
import { rulesDoc } from "./rules-doc";

const file = join(import.meta.dirname, "..", "..", "..", "..", "docs", "schema-rules.md");

// `make schema-doc` runs this file with MARGIN_WRITE_SCHEMA_DOC=1 to write the doc. Everywhere
// else, make check included, it fails when the doc on disk differs from what the rules say.
test("docs/schema-rules.md is what the rule table generates", () => {
  if (process.env.MARGIN_WRITE_SCHEMA_DOC === "1") writeFileSync(file, rulesDoc());
  let onDisk = "";
  try {
    onDisk = readFileSync(file, "utf8");
  } catch {
    throw new Error("docs/schema-rules.md is missing; run make schema-doc");
  }
  expect(onDisk, "docs/schema-rules.md is stale; run make schema-doc").toBe(rulesDoc());
});

test("the doc holds each rule with what it looks for, its schema, what it says, its fix or the lack of one, and its query", () => {
  const doc = rulesDoc();
  expect(doc.split("\n")[0]).toBe("# Schema review rules");
  expect(doc.split("\n").filter((line) => line.startsWith("## "))).toEqual([
    "## no-primary-key",
    "## unique-nullable",
    "## foreign-key-no-index",
    "## cascade-depth",
    "## mixed-types",
    "## naming-mismatch",
    "## write-no-where",
    "## equals-null",
    "## not-in-nullable",
    "## limit-no-order",
    "## select-star",
    "## filter-no-index",
    "## plan-row-estimate",
    "## plan-seq-scan-filter",
    "## plan-sort-disk",
  ]);
  for (const rule of reviewRules) {
    const fixture = reviewFixtures.find(({ name }) => name === rule.id);
    expect(doc, rule.id).toContain(`## ${rule.id}\n\n${rule.about}\n`);
    expect(doc, rule.id).toContain(rule.explanation);
    expect(doc, rule.id).toContain("```" + (fixture?.lang ?? "sql") + "\n" + (fixture?.firing ?? "no fixture") + "\n```\n");
    for (const { check } of fixture?.found ?? []) if (check !== undefined) expect(doc, rule.id).toContain("```sql\n" + check + "\n```\n");
  }
  expect(doc).toContain("It says, at `events`, as a warning: events has no primary key.\n\nIt offers no fix, since no one answer is right every time.");
  expect(doc).toContain("It says, at `REFERENCES users (id)`, as a note: orders.user_id references users and has no index.\n\nIts fix leaves the schema as:\n\n```sql\nCREATE TABLE users (");
  expect(doc).toContain('With `{"naming":{"pk":"pk_{table}","fk":"fk_{table}_{column}"}}` in `.margin/schema.json`:');
  expect(doc).toContain("Listed under indexes. Its evidence is inferred, which means it follows from the note's text and from how the database works.");
  // A rule over queries has no query to run, so its part ends with what it says or with its fix.
  expect(doc).toContain("It says, at `LIMIT`, as a note: LIMIT with no ORDER BY takes whichever rows come first.\n\nIt offers no fix, since no one answer is right every time.\n\n## select-star");
  expect(doc.split("To look for the same thing in the database:").length - 1).toBe(7);
  expect(doc.includes(String.fromCodePoint(0x2014)), "the doc holds no em dash").toBe(false);
  // A plan is shown as the json it was pasted as, and its rule says where in it the finding is.
  expect(doc).toContain('Listed under plans. Its evidence is observed, which means a plan the database gave shows it.');
  expect(doc).toContain('```json\n[\n  {\n    "Plan": {\n      "Node Type": "Sort",');
  expect(doc).toContain('It says, at `"Node Type": "Sort"`, as a warning: Sort did not fit in memory and wrote 5,848 kB to disk.');
  expect(doc).toContain("Above 100,000 rows such a finding is a warning in place of a note");
  expect(doc).toContain("```yaml\n---\nworkload:\n  orders: 2000000\n  users: 50000\n---\n```\n");
  expect(doc.endsWith(".\n") && !doc.endsWith("\n\n")).toBe(true);
});
