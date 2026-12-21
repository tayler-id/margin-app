import { sqlOf } from "../../flavors/front-matter";
import { sqlBlocks } from "../blocks";
import { codeReadable } from "../code/index";
import type { Dialect } from "../dialects";
import type { SchemaModel } from "../model";
import { parseSchema } from "../parse";
import { cascadeDepth } from "./cascade";
import { dismissed, statementOf } from "./dismiss";
import { foreignKeyNoIndex } from "./indexes";
import { noPrimaryKey, uniqueNullable } from "./keys";
import { namingMismatch } from "./naming";
import { planRowEstimate, planSeqScanFilter, planSortDisk } from "./plans";
import { equalsNull, filterNoIndex, limitNoOrder, notInNullable, selectStar, writeNoWhere } from "./queries";
import type { Live, ReviewFinding, ReviewInput, ReviewRule } from "./rule";
import { mixedTypes } from "./types";
import { workloadOf } from "./workload";

export const reviewRules: readonly ReviewRule[] = [noPrimaryKey, uniqueNullable, foreignKeyNoIndex, cascadeDepth, mixedTypes, namingMismatch, writeNoWhere, equalsNull, notInNullable, limitNoOrder, selectStar, filterNoIndex, planRowEstimate, planSeqScanFilter, planSortDisk];

/** A note read for Review: what was found, how many findings a comment in the note dismissed, and the model they were found in. */
export interface Reviewed {
  readonly findings: readonly ReviewFinding[];
  readonly dismissed: number;
  readonly model: SchemaModel;
  /** The line of a statement that runs into the next for want of a semicolon, which Review says when it raises nothing (M23-P3.8). */
  readonly unended?: number;
}

/** The first statement whose text goes on, after its first line, into a line that starts another statement. */
function unendedLine(note: string, model: SchemaModel): number | undefined {
  const next = /\n[ \t]*(?:CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|SELECT|COMMENT|WITH)\b/i;
  const one = model.statements.find(({ span }) => next.test(note.slice(span.from, span.to)));
  return one ? note.slice(0, one.span.from).split("\n").length : undefined;
}

/**
 * Marks each finding whose statement sits outside a ```sql block, in an ORM model or a code string,
 * and takes its fix away, since a fix, a dismissal and a proposal each write SQL (M36.F2).
 */
function outsideSql(note: string, model: SchemaModel, findings: readonly ReviewFinding[]): ReviewFinding[] {
  const blocks = sqlBlocks(note);
  return findings.map((finding) => {
    const statement = statementOf(model, finding);
    if (!statement || blocks.some(({ from, to }) => from <= statement.span.from && statement.span.to <= to)) return finding;
    const { fix: _, ...rest } = finding;
    return { ...rest, outsideSql: true };
  });
}

/**
 * A note's findings and what its comments dismissed, read in the dialect and with the table sizes
 * its front matter gives (M23.4, M23.6). `live` holds what a connection added: its own sizes, which
 * go before the note's, and the plans it gave (M23.8).
 */
export function reviewedNote(note: string, fallback: Dialect, naming: ReviewInput["naming"], live: Live = {}): Reviewed {
  const model = parseSchema(note, sqlOf(note, fallback).dialect, { code: true });
  // The query rules lex the note, so a code string's interpolations and escapes reach them blanked.
  const all = reviewSchema({ note: codeReadable(note), model, naming, workload: workloadOf(note), ...live });
  const findings = outsideSql(note, model, all.filter((finding) => !dismissed(note, model, finding)));
  const unended = unendedLine(note, model);
  return { findings, dismissed: all.length - findings.length, model, ...(unended === undefined ? {} : { unended }) };
}

/** A note's findings, without those a comment in the note dismisses. */
export function reviewNote(note: string, fallback: Dialect, naming: ReviewInput["naming"]): readonly ReviewFinding[] {
  return reviewedNote(note, fallback, naming).findings;
}

/** Every review rule's findings over the note's schema, its queries and the plans pasted into it, in note order (M23.1 to M23.3). */
export function reviewSchema(input: ReviewInput): readonly ReviewFinding[] {
  const found = reviewRules.flatMap((rule) => rule.run(input)).sort((a, b) => a.span.from - b.span.from);
  // Every check query reads PostgreSQL's catalogs, so it is no use to a note in another dialect.
  return input.model.dialect.id === "postgresql" ? found : found.map(({ check: _, ...finding }) => finding);
}
