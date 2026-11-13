import type { SchemaModel, Statement } from "../model";
import type { ReviewFinding, TextEdit } from "./rule";

/** A comment that tells Review to leave one rule's finding out of the statement under it. What follows the rule is the reason. */
const ignores = /^[ \t]*--[ \t]*margin-review:[ \t]*ignore[ \t]+(\S+)/;

/** The statement a finding sits in, or nothing for a finding in a plan, which is no SQL. */
export function statementOf(model: SchemaModel, finding: ReviewFinding): Statement | undefined {
  return model.statements.find((one) => one.span.from <= finding.span.from && finding.span.to <= one.span.to);
}

/** Where the line that holds `at` begins. */
const lineStart = (note: string, at: number): number => note.lastIndexOf("\n", at - 1) + 1;

/**
 * Whether a comment above the finding's statement tells Review to leave this rule's finding out
 * (M23.6). The comments stand on the lines directly above the statement, one rule to a line.
 */
export function dismissed(note: string, model: SchemaModel, finding: ReviewFinding): boolean {
  const statement = statementOf(model, finding);
  if (!statement) return false;
  let end = lineStart(note, statement.span.from) - 1;
  while (end > 0) {
    const start = lineStart(note, end);
    const rule = ignores.exec(note.slice(start, end))?.[1];
    if (rule === undefined) return false;
    if (rule === finding.rule) return true;
    end = start - 1;
  }
  return false;
}

/** The edit that dismisses a finding: a comment on a line of its own above the statement, at its indent, with the rule and the reason given. */
export function dismissEdit(note: string, model: SchemaModel, finding: ReviewFinding, reason: string): TextEdit | undefined {
  const statement = statementOf(model, finding);
  if (!statement) return undefined;
  const start = lineStart(note, statement.span.from);
  const indent = /^[ \t]*/.exec(note.slice(start, statement.span.from))?.[0] ?? "";
  const said = reason.replace(/\s+/g, " ").trim();
  return { from: start, to: start, insert: `${indent}-- margin-review: ignore ${finding.rule}${said === "" ? "" : ` ${said}`}\n` };
}

/** What a fix changes, as the lines it touches before and after it is made. */
export function fixPreview(note: string, fix: readonly TextEdit[]): { before: string; after: string } {
  if (fix.length === 0) return { before: "", after: "" };
  const start = lineStart(note, Math.min(...fix.map(({ from }) => from)));
  const newline = note.indexOf("\n", Math.max(...fix.map(({ to }) => to)));
  const before = note.slice(start, newline < 0 ? note.length : newline);
  const after = [...fix].sort((a, b) => b.from - a.from).reduce((text, { from, to, insert }) => text.slice(0, from - start) + insert + text.slice(to - start), before);
  return { before, after };
}
