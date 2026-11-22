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
  /** The connection whose plan shows the finding, for a plan Margin fetched (M23.8). A plan pasted into the note names none. */
  readonly source?: string;
  /** The statement sits in an ORM model or a code string, which a fix, a dismissal or a proposal would write SQL into (M36.F2). */
  readonly outsideSql?: true;
}

/** The rows a connection gave for the note's tables (M23.8). */
export interface ObservedSizes {
  /** The connection's name, as a finding names it. */
  readonly source: string;
  /** Whether the numbers are counts. PostgreSQL gives its planner's estimate, and SQLite counts. */
  readonly exact: boolean;
  readonly rows: ReadonlyMap<NameKey, number>;
  /** The note's tables the connection gave no number for: it lacks the table, or PostgreSQL has not analyzed it. */
  readonly without: readonly string[];
}

/** A plan a connection gave for one statement of the note (M23.8). It is kept beside the note and never written into it. */
export interface LivePlan {
  /** The plan as `EXPLAIN (FORMAT JSON)` printed it. */
  readonly text: string;
  /** The statement as it was sent, so an edit to it can be told. */
  readonly sql: string;
  /** Where the statement is in the note, which is where the plan's findings point. */
  readonly span: Span;
  readonly source: string;
}

/** What a connection adds to a review. With neither, the review reads the note alone. */
export interface Live {
  readonly observed?: ObservedSizes;
  readonly plans?: readonly LivePlan[];
}

export interface ReviewInput {
  readonly note: string;
  readonly model: SchemaModel;
  /** The names the folder's settings file states. A kind it leaves out has no convention to break. */
  readonly naming: Partial<NamingConvention>;
  /** The rows the note expects in a table, where its front matter says. Left out, no table has a size. */
  readonly workload?: ReadonlyMap<NameKey, number>;
  /** The rows a connection gave. For a table it holds a number for, that number goes and the note's does not. */
  readonly observed?: ObservedSizes;
  /** The plans a connection gave for statements of the note. */
  readonly plans?: readonly LivePlan[];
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
