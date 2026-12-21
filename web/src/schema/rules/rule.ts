import type { SchemaModel, Span } from "../model";

export type RuleId =
  | "missing-table"
  | "missing-column"
  | "foreign-key-types"
  | "duplicate-name"
  | "long-name"
  | "unknown-type"
  | "newer-feature"
  | "server-missing-table"
  | "server-missing-column"
  | "server-type"
  | "server-missing-index";
export type Severity = "error" | "warning" | "info";
/** How a finding is known. Structural means the note's own text proves it, observed that a server's catalog does. */
export type Evidence = "structural" | "observed";
export type Category = "reference" | "name" | "type" | "version";

export interface Finding {
  rule: RuleId;
  severity: Severity;
  evidence: Evidence;
  category: Category;
  title: string;
  explanation: string;
  span: Span;
}

export interface Rule {
  id: RuleId;
  run(model: SchemaModel): readonly Finding[];
}
