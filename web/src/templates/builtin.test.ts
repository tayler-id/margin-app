import { expect, test } from "vitest";
import { expandSnippet } from "../snippets/expand";
import { parseSnippet } from "../snippets/parse";
import { allTemplates, builtinTemplates, printTemplate } from "./builtin";

const values = { TITLE: "Plan", DATE: "2026-11-12", TIME: "09:05", CLIPBOARD: "" };
const printed = (name: string): string => {
  const template = builtinTemplates.find((each) => each.name === name);
  if (!template) throw new Error(`no template ${name}`);
  return expandSnippet(parseSnippet(template.body), values).text;
};

test("the built-in templates are these nine, in this order: the five kinds of note, then the four for a schema (M21.4)", () => {
  expect(builtinTemplates.map(({ name }) => name)).toEqual(["Meeting notes", "Spec", "Research", "Journal", "Article", "Schema", "Data dictionary", "Migration plan", "Decision record"]);
});

test("Schema prints a sentence and a sql block with one table, its name linked to its key's name", () => {
  expect(printed("Schema")).toBe("# Plan\n\nWhat this schema holds, in a sentence.\n\n```sql\nCREATE TABLE name (\n  id bigint NOT NULL,\n  \n  CONSTRAINT pk_name PRIMARY KEY (id)\n);\n```\n");
  const schema = builtinTemplates.find(({ name }) => name === "Schema");
  // The table's name is field 2, at "CREATE TABLE " and again after "pk_".
  expect(schema && expandSnippet(parseSnippet(schema.body), values).stops.find(({ index }) => index === 2)?.ranges).toEqual([
    { from: 68, to: 72 },
    { from: 116, to: 120 },
  ]);
});

test("Data dictionary prints a table of four columns with one row to fill", () => {
  expect(printed("Data dictionary")).toBe("# Plan\n\n| Table | Column | Type | Meaning |\n| --- | --- | --- | --- |\n| table | column | type | what it holds |\n");
});

test("Migration plan prints the date, a status to choose, and four sections", () => {
  expect(printed("Migration plan")).toBe("# Plan\n\n- Date: 2026-11-12\n- Status: Planned\n\n## Goal\n\nWhat changes, and why now.\n\n## Steps\n\n1. \n\n## Rollback\n\n## Checks\n");
});

test("Decision record prints the date, a status to choose, and three sections", () => {
  expect(printed("Decision record")).toBe("# Plan\n\n- Date: 2026-11-12\n- Status: Proposed\n\n## Context\n\nWhat forces this decision.\n\n## Decision\n\n\n\n## Consequences\n");
});

test("Meeting notes prints the title, the date and three sections", () => {
  expect(printed("Meeting notes")).toBe("# Plan\n\n2026-11-12, with who was there\n\n## Agenda\n\n- \n\n## Notes\n\n\n\n## Actions\n\n- [ ] ");
});

test("Spec prints a status to choose, an owner and five sections", () => {
  expect(printed("Spec")).toBe("# Plan\n\n- Status: Draft\n- Owner: name\n- Date: 2026-11-12\n\n## Problem\n\n\n\n## Goals\n\n## Out of scope\n\n## Design\n\n## Open questions\n");
});

test("Research prints a question, sources and findings", () => {
  expect(printed("Research")).toBe("# Plan\n\n- Question: what you want to find out\n- Date: 2026-11-12\n\n## Sources\n\n- \n\n## Findings\n\n\n\n## What it means\n");
});

test("Journal prints the title with the date and time under it", () => {
  expect(printed("Journal")).toBe("# Plan\n\n2026-11-12, 09:05\n\n");
});

test("Article prints a summary line and a first section", () => {
  expect(printed("Article")).toBe("# Plan\n\nOne sentence that says what this is about.\n\n## First section\n\n");
});

test("the fields of Spec are its status, with three choices, then its owner, and the caret ends under Problem", () => {
  const spec = builtinTemplates.find(({ name }) => name === "Spec");
  expect(spec && expandSnippet(parseSnippet(spec.body), values).stops).toEqual([
    { index: 1, ranges: [{ from: 18, to: 23 }], choices: ["Draft", "In review", "Accepted"] },
    { index: 2, ranges: [{ from: 33, to: 37 }] },
    { index: 0, ranges: [{ from: 70, to: 70 }] },
  ]);
});

test("the user's templates follow the built-in ones, in the order they came", () => {
  const user = [
    { name: "Zeta", body: "z" },
    { name: "Alpha", body: "a" },
  ];
  expect(allTemplates(user).map(({ name }) => name)).toEqual(["Meeting notes", "Spec", "Research", "Journal", "Article", "Schema", "Data dictionary", "Migration plan", "Decision record", "Zeta", "Alpha"]);
  expect(allTemplates([]).map(({ name }) => name)).toEqual(["Meeting notes", "Spec", "Research", "Journal", "Article", "Schema", "Data dictionary", "Migration plan", "Decision record"]);
});

test("a user's template with a built-in one's name takes its place, whatever its case", () => {
  const merged = allTemplates([
    { name: "spec", body: "mine" },
    { name: "Retro", body: "r" },
  ]);
  expect(merged.map(({ name, body }) => (name === "spec" || name === "Retro" ? `${name}=${body}` : name))).toEqual(["Meeting notes", "spec=mine", "Research", "Journal", "Article", "Schema", "Data dictionary", "Migration plan", "Decision record", "Retro=r"]);
});

test("a template prints as plain text, with its variables filled and each field showing its default", () => {
  expect(printTemplate({ name: "Retro", body: "# $TITLE retro\n\n${1|Good,Bad|} on $DATE: ${2:what happened}$0" }, values)).toBe("# Plan retro\n\nGood on 2026-11-12: what happened");
  expect(printTemplate({ name: "Plain", body: "No fields." }, values)).toBe("No fields.");
});
