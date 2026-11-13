import type { NamingConvention } from "../config";
import type { NameKey, SchemaModel, Span } from "../model";
import type { Severity } from "../rules/rule";

export type ReviewRuleId =
  | "no-primary-key"
  | "foreign-key-no-index"
  | "unique-nullable"
  | "cascade-depth"
  | "mixed-types"
  | "naming-mismatch"
  | "write-no-where"
  | "equals-null"
  | "not-in-nullable"
  | "limit-no-order"
  | "select-star"
  | "filter-no-index"
  | "plan-row-estimate"
  | "plan-seq-scan-filter"
  | "plan-sort-disk";
/** What the review list groups by, each under its own kicker. */
export type ReviewCategory = "keys" | "indexes" | "deletes" | "types" | "names" | "queries" | "plans";
/**
 * Structural means the note's own text proves it. Inferred means it follows from the text and from
 * how the database works. Observed means a plan the database gave shows it. Needs context means
 * the note does not hold what would settle it.
 */
export type ReviewEvidence = "structural" | "inferred" | "observed" | "needsContext";

/** One change to the note, in note offsets. */
export interface TextEdit {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}

export interface ReviewFinding {
  readonly rule: ReviewRuleId;
  readonly severity: Severity;
  readonly evidence: ReviewEvidence;
  readonly category: ReviewCategory;
  readonly title: string;
  readonly explanation: string;
  readonly span: Span;
  /** The edits that settle the finding, where one answer is right for every schema. */
  readonly fix?: readonly TextEdit[];
  /** A query for a real PostgreSQL. It gives a row when the finding holds there and none when it does not. A note in another dialect has none. */
  readonly check?: string;
}

export interface ReviewInput {
  readonly note: string;
  readonly model: SchemaModel;
  /** The names the folder's settings file states. A kind it leaves out has no convention to break. */
  readonly naming: Partial<NamingConvention>;
  /** The rows the note expects in a table, where its front matter says. Left out, no table has a size. */
  readonly workload?: ReadonlyMap<NameKey, number>;
}

export interface ReviewRule {
  readonly id: ReviewRuleId;
  readonly category: ReviewCategory;
  /** How the rule knows, when the note holds what it needs. */
  readonly evidence: "structural" | "inferred" | "observed";
  /** What the rule looks for, as one line. */
  readonly about: string;
  /** Why it matters and what to do, for Explain and for the rule's page. */
  readonly explanation: string;
  run(input: ReviewInput): readonly ReviewFinding[];
}
