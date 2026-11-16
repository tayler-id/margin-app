import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { createMarkdown } from "./profiles";

// AppTests/NoteHealthTests.swift reads the same file, so the ids native gives a note's headings
// are the ones the preview renders (M16.F3).
const { cases } = JSON.parse(readFileSync(new URL("./heading-ids-fixtures.json", import.meta.url), "utf8")) as { cases: { name: string; headings: string[]; ids: string[] }[] };

test("the fixture file holds every case", () => {
  expect(cases.length).toBe(10);
});

test.each(cases)("heading ids: $name", ({ headings, ids }) => {
  const html = createMarkdown("all").render(headings.map((heading) => `## ${heading}`).join("\n\n"));
  const opened = [...html.matchAll(/<h2([^>]*)>/g)].map((tag) => /\bid="([^"]*)"/.exec(tag[1] ?? "")?.[1] ?? "");
  expect(opened).toEqual(ids);
});

// M16.F4: AppTests/NoteSafetyTests.swift reads these with native's reader of a heading's Markdown.
const sourced = JSON.parse(readFileSync(new URL("./heading-sources-fixtures.json", import.meta.url), "utf8")) as { cases: { name: string; sources: string[]; ids: string[] }[] };

test("the file of headings as written holds every case", () => {
  expect(sourced.cases.length).toBe(7);
});

test.each(sourced.cases)("heading ids from Markdown: $name", ({ sources, ids }) => {
  const html = createMarkdown("all").render(sources.map((source) => `## ${source}`).join("\n\n"));
  const opened = [...html.matchAll(/<h2([^>]*)>/g)].map((tag) => /\bid="([^"]*)"/.exec(tag[1] ?? "")?.[1] ?? "");
  expect(opened).toEqual(ids);
});
