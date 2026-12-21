import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { cheatSections } from "./cheat-sheet";

// The Search Filters Cheat Sheet shows bridge/search-filters.json, whose rows a Swift test parses
// with the Query search uses.

const file = JSON.parse(readFileSync(join(__dirname, "../../../bridge/search-filters.json"), "utf8")) as { rows: { section: string; said: string; gives: string }[] };

test("the sheet shows every row of the shared file, by section", () => {
  const sheet = cheatSections("search");
  expect(sheet.map(({ title }) => title)).toEqual(["Tags and properties", "Dates", "What a note holds", "Words"]);
  expect(sheet.flatMap(({ rows }) => rows)).toEqual(file.rows.map(({ said, gives }) => ({ said, gives })));
});
