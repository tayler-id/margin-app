import { expandSnippet } from "../snippets/expand";
import { parseSnippet, type VariableName } from "../snippets/parse";

/** A note's starting text, in the snippet syntax of `web/src/snippets/parse.ts`. */
export interface Template {
  readonly name: string;
  readonly body: string;
}

const lines = (...text: string[]): string => text.join("\n");

/** The templates Margin ships (M18.3), the five kinds the owner's map names. */
export const builtinTemplates: readonly Template[] = [
  { name: "Meeting notes", body: lines("# $TITLE", "", "$DATE, with ${1:who was there}", "", "## Agenda", "", "- $2", "", "## Notes", "", "$0", "", "## Actions", "", "- [ ] ") },
  {
    name: "Spec",
    body: lines("# $TITLE", "", "- Status: ${1|Draft,In review,Accepted|}", "- Owner: ${2:name}", "- Date: $DATE", "", "## Problem", "", "$0", "", "## Goals", "", "## Out of scope", "", "## Design", "", "## Open questions", ""),
  },
  { name: "Research", body: lines("# $TITLE", "", "- Question: ${1:what you want to find out}", "- Date: $DATE", "", "## Sources", "", "- $2", "", "## Findings", "", "$0", "", "## What it means", "") },
  { name: "Journal", body: lines("# $TITLE", "", "$DATE, $TIME", "", "$0") },
  { name: "Article", body: lines("# $TITLE", "", "${1:One sentence that says what this is about.}", "", "## ${2:First section}", "", "$0") },
  // The four for a schema (M21.4). The table's key is named by the default convention, pk_{table}.
  {
    name: "Schema",
    body: lines("# $TITLE", "", "${1:What this schema holds, in a sentence.}", "", "```sql", "CREATE TABLE ${2:name} (", "  id bigint NOT NULL,", "  $0", "  CONSTRAINT pk_$2 PRIMARY KEY (id)", ");", "```", ""),
  },
  { name: "Data dictionary", body: lines("# $TITLE", "", "| Table | Column | Type | Meaning |", "| --- | --- | --- | --- |", "| ${1:table} | ${2:column} | ${3:type} | ${4:what it holds} |", "") },
  {
    name: "Migration plan",
    body: lines("# $TITLE", "", "- Date: $DATE", "- Status: ${1|Planned,Running,Done,Rolled back|}", "", "## Goal", "", "${2:What changes, and why now.}", "", "## Steps", "", "1. $0", "", "## Rollback", "", "## Checks", ""),
  },
  {
    name: "Decision record",
    body: lines("# $TITLE", "", "- Date: $DATE", "- Status: ${1|Proposed,Accepted,Superseded|}", "", "## Context", "", "${2:What forces this decision.}", "", "## Decision", "", "$0", "", "## Consequences", ""),
  },
];

/** A template as plain text, with its variables filled and each field showing its default, as Draft from Template sends it (M18.6). */
export function printTemplate(template: Template, values: Readonly<Record<VariableName, string>>): string {
  return expandSnippet(parseSnippet(template.body), values).text;
}

const sameName = (a: Template, b: Template): boolean => a.name.toLowerCase() === b.name.toLowerCase();

/**
 * The built-in templates, then the user's in the order native sent them. A user's template with a
 * built-in one's name takes its place, so a file named Spec.md changes what Spec inserts.
 */
export function allTemplates(user: readonly Template[]): Template[] {
  const kept = builtinTemplates.map((builtin) => user.find((own) => sameName(own, builtin)) ?? builtin);
  return [...kept, ...user.filter((own) => !builtinTemplates.some((builtin) => sameName(own, builtin)))];
}
