import type { SchemaModel, Statement } from "../model";
import type { ReviewFinding, TextEdit } from "./rule";

/**
 * A comment that tells Review to leave one finding out of the statement under it: its rule, then
 * the finding's title in brackets, then the reason. A comment with no title, as Margin wrote before
 * M24.394, answers every finding of its rule in the statement.
 */
const ignores = /^[ \t]*--[ \t]*margin-review:[ \t]*ignore[ \t]+([^\s[]+)(?:[ \t]+\[([^\]]*)\])?/;

/** A finding's title as a dismissal names it, with a bracket that would end the name changed. */
const subject = (finding: ReviewFinding): string => finding.title.replaceAll("]", ")");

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
  // The comments above a line answer the statement that starts it, and not one later on it (M23-P3.6).
  const first = lineStart(note, statement.span.from);
  if (note.slice(first, statement.span.from).trim() !== "") return false;
  let end = first - 1;
  while (end > 0) {
    const start = lineStart(note, end);
    const found = ignores.exec(note.slice(start, end).replace(/\r$/, ""));
    if (!found) return false;
    if (found[1] === finding.rule && (found[2] === undefined || found[2] === subject(finding))) return true;
    end = start - 1;
  }
  return false;
}

/** The edit that dismisses a finding: a comment on a line of its own above the statement, at its indent, with the rule and the reason given. */
export function dismissEdit(note: string, model: SchemaModel, finding: ReviewFinding, reason: string): TextEdit | undefined {
  const statement = statementOf(model, finding);
  if (!statement) return undefined;
  const start = lineStart(note, statement.span.from);
  const before = note.slice(start, statement.span.from);
  const indent = /^[ \t]*/.exec(before)?.[0] ?? "";
  const said = reason.replace(/\s+/g, " ").trim();
  // A CRLF note keeps CRLF (M23-P3.6).
  const end = note.includes("\r\n") ? "\r\n" : "\n";
  const comment = `-- margin-review: ignore ${finding.rule} [${subject(finding)}]${said === "" ? "" : ` ${said}`}`;
  // A statement that shares its line with one before it starts a line of its own, under its comment.
  if (before.trim() !== "") return { from: statement.span.from, to: statement.span.from, insert: `${end}${indent}${comment}${end}${indent}` };
  return { from: start, to: start, insert: `${indent}${comment}${end}` };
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
