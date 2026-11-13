import { cascadeDepth } from "./cascade";
import { foreignKeyNoIndex } from "./indexes";
import { noPrimaryKey, uniqueNullable } from "./keys";
import { namingMismatch } from "./naming";
import { planRowEstimate, planSeqScanFilter, planSortDisk } from "./plans";
import { equalsNull, filterNoIndex, limitNoOrder, notInNullable, selectStar, writeNoWhere } from "./queries";
import type { ReviewFinding, ReviewInput, ReviewRule } from "./rule";
import { mixedTypes } from "./types";

export const reviewRules: readonly ReviewRule[] = [noPrimaryKey, uniqueNullable, foreignKeyNoIndex, cascadeDepth, mixedTypes, namingMismatch, writeNoWhere, equalsNull, notInNullable, limitNoOrder, selectStar, filterNoIndex, planRowEstimate, planSeqScanFilter, planSortDisk];

/** Every review rule's findings over the note's schema, its queries and the plans pasted into it, in note order (M23.1 to M23.3). */
export function reviewSchema(input: ReviewInput): readonly ReviewFinding[] {
  const found = reviewRules.flatMap((rule) => rule.run(input)).sort((a, b) => a.span.from - b.span.from);
  // Every check query reads PostgreSQL's catalogs, so it is no use to a note in another dialect.
  return input.model.dialect.id === "postgresql" ? found : found.map(({ check: _, ...finding }) => finding);
}
