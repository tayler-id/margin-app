import type { ReviewCategory, ReviewEvidence, ReviewFinding } from "./rule";

/** One line of the Review list: a finding, what the list shows for it, and the group it stands under. */
export interface ReviewRow {
  readonly finding: ReviewFinding;
  /** The category's name, which the list writes once over the first row of each group. */
  readonly group: string;
  /** The severity's glyph and word, which lead the title in heavier type. */
  readonly lead: string;
  readonly text: string;
  readonly detail: string;
}

/** The groups in the order the list shows them, with the word each goes under. */
const groups: readonly (readonly [ReviewCategory, string])[] = [
  ["keys", "Keys"],
  ["indexes", "Indexes"],
  ["deletes", "Deletes"],
  ["types", "Types"],
  ["names", "Names"],
  ["queries", "Queries"],
  ["plans", "Plans"],
];
/** The glyph and the word M20's diagnostics give each severity, so the two read alike and neither needs color. */
const marks = { error: "\u00d7 Error", warning: "! Warning", info: "i Note" } as const;
const proofs: Readonly<Record<ReviewEvidence, string>> = { structural: "Structural", inferred: "Inferred", observed: "Observed", needsContext: "Needs context" };

/** The Review list's rows (M23.5): by group in the order above, and within a group in the order of the note. */
export function reviewRows(note: string, findings: readonly ReviewFinding[]): ReviewRow[] {
  const line = (at: number): number => note.slice(0, at).split("\n").length;
  return groups.flatMap(([category, group]) =>
    findings
      .filter((finding) => finding.category === category)
      .sort((a, b) => a.span.from - b.span.from)
      .map((finding) => ({ finding, group, lead: marks[finding.severity], text: finding.title, detail: `${proofs[finding.evidence]}${finding.source === undefined ? "" : ` on ${finding.source}`} \u00b7 line ${line(finding.span.from)}` })),
  );
}
