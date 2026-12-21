import { expect, test } from "vitest";
import { createMarkdown } from "../flavors/profiles";
import { cheatSections } from "./cheat-sheet";
import { markdownSections } from "./markdown-cheat";
import { allCommands } from "../commands/registry";

// The Markdown Cheat Sheet lists only what Margin's renderer reads: each row's source, rendered in
// the All flavor, holds the HTML the row names.

const md = createMarkdown("all");

test.each(markdownSections.flatMap(({ rows }) => rows).map((row) => [row.said.replaceAll("\n", "⏎"), row] as const))("%s makes what the sheet says", (_name, row) => {
  expect(md.render(row.said)).toContain(row.makes);
});

test("the sheet shows every row, by section, with what each does", () => {
  const sheet = cheatSections("markdown");
  expect(sheet.map(({ title }) => title)).toEqual(["Text", "Headings", "Lists and tasks", "Links", "Blocks", "Tables", "Math and diagrams"]);
  expect(sheet[0]?.rows[0]).toEqual({ said: "**bold**", gives: "Bold, also ⌘B" });
  expect(sheet[1]?.rows[0]).toEqual({ said: "# Title", gives: "Heading 1, also ⌥⌘1" });
  expect(sheet[0]?.rows.find(({ said }) => said === "==marked==")).toEqual({ said: "==marked==", gives: "Highlight" });
});

test("every command a row names is in the command table", () => {
  const ids = new Set(allCommands().map(({ id }) => id as string));
  expect(markdownSections.flatMap(({ rows }) => rows).flatMap(({ command }) => (command && !ids.has(command) ? [command] : []))).toEqual([]);
});
