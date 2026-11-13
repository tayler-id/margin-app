import { sqlOf } from "../../flavors/front-matter";
import type { Dialect } from "../dialects";
import type { SchemaModel } from "../model";
import { parseSchema } from "../parse";
import { cascadeDepth } from "./cascade";
import { dismissed } from "./dismiss";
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
}

/**
 * A note's findings and what its comments dismissed, read in the dialect and with the table sizes
 * its front matter gives (M23.4, M23.6). `live` holds what a connection added: its own sizes, which
 * go before the note's, and the plans it gave (M23.8).
 */
export function reviewedNote(note: string, fallback: Dialect, naming: ReviewInput["naming"], live: Live = {}): Reviewed {
  const model = parseSchema(note, sqlOf(note, fallback).dialect);
  const all = reviewSchema({ note, model, naming, workload: workloadOf(note), ...live });
  const findings = all.filter((finding) => !dismissed(note, model, finding));
  return { findings, dismissed: all.length - findings.length, model };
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
