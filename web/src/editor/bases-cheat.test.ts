import { expect, test } from "vitest";
import { baseSyntax } from "../bases/syntax";
import { cheatSections } from "./cheat-sheet";

// The Bases Cheat Sheet is the table docs/bases.md is made from, grouped by where each piece goes,
// with a note on what Margin keeps as written rather than reads.

test("the sheet lists every piece of base syntax by where it goes, and says which Margin only keeps", () => {
  const sheet = cheatSections("bases");
  expect(sheet.map(({ title }) => title)).toEqual(["In a base", "In a view", "In a filter", "In a note"]);
  expect(sheet.flatMap(({ rows }) => rows)).toHaveLength(baseSyntax.length);
  expect(sheet[2]?.rows.find(({ said }) => said.startsWith("file.hasTag(\"work\")"))).toEqual({ said: 'file.hasTag("work")', gives: "A note holds the tag, in its front matter or its text." });
  expect(sheet[0]?.rows.find(({ said }) => said === "formulas")).toEqual({ said: "formulas", gives: "Stays in the file as written, and the view shows it as Not supported.", note: "Margin keeps this as written and does not read it." });
});
