import type { Dialect } from "./dialects";

/** Offsets into the note, so a diagnostic lands on the text as written. */
export interface Span {
  from: number;
  to: number;
}

/** A name folded by the dialect's rules, so `Users`, `users` and `public.users` compare equal. */
export type NameKey = string & { readonly brand: "NameKey" };

/** A name as written, where it was written, and what it folds to. */
export interface NameRef {
  name: string;
  key: NameKey;
  span: Span;
}

export interface Column {
  name: string;
  key: NameKey;
  type: string;
  params: readonly string[];
  notNull: boolean;
  default?: string;
  /** `GENERATED ...`, as written. */
  generated?: string;
  /** Column clauses Margin keeps but does not read, as written. */
  extra?: string;
  span: Span;
  nameSpan: Span;
  typeSpan: Span;
}

export type Constraint =
  | { kind: "primaryKey"; name?: NameRef; columns: readonly NameRef[]; span: Span }
  | { kind: "foreignKey"; name?: NameRef; columns: readonly NameRef[]; table: NameRef; refColumns: readonly NameRef[]; onDelete?: string; onUpdate?: string; deferrable?: boolean; span: Span }
  | { kind: "unique"; name?: NameRef; columns: readonly NameRef[]; nullsNotDistinct?: boolean; nullsNotDistinctSpan?: Span; span: Span }
  | { kind: "check"; name?: NameRef; expression: string; span: Span }
  | { kind: "exclude"; name?: NameRef; text: string; span: Span };

export interface Table {
  name: string;
  key: NameKey;
  nameSpan: Span;
  columns: readonly Column[];
  constraints: readonly Constraint[];
  /** What follows the column list, as written. */
  options?: string;
  /** A second `CREATE` of this name changes nothing when it says this. */
  ifNotExists?: true;
  span: Span;
}

/** One indexed column or expression. `column` is set when it is a plain name. */
export interface IndexPart {
  text: string;
  span: Span;
  column?: NameRef;
}

export interface Index {
  name?: NameRef;
  table: NameRef;
  parts: readonly IndexPart[];
  unique: boolean;
  where?: string;
  method?: string;
  include?: readonly NameRef[];
  nullsNotDistinct?: boolean;
  nullsNotDistinctSpan?: Span;
  ifNotExists?: true;
  span: Span;
}

export type Statement =
  | { kind: "table"; table: Table; span: Span }
  | { kind: "index"; index: Index; span: Span }
  /** `ALTER TABLE ... ADD`, for one or more columns and constraints. */
  | { kind: "alter"; table: NameRef; columns: readonly Column[]; constraints: readonly Constraint[]; span: Span }
  | { kind: "drop"; what: "table" | "index" | "type"; names: readonly NameRef[]; span: Span }
  | { kind: "enum"; name: string; key: NameKey; nameSpan: Span; values: readonly string[]; span: Span }
  /** `COMMENT ON target IS 'text'`. `target` is as written, and starts at `targetFrom` in the note. */
  | { kind: "comment"; target: string; targetFrom: number; text: string; span: Span }
  | { kind: "query"; text: string; span: Span }
  | { kind: "unknown"; text: string; span: Span; reason: string }
  /** Comments between statements. Nothing to check, and kept so no byte has no home. */
  | { kind: "remark"; text: string; span: Span };

export interface SchemaModel {
  dialect: Dialect;
  statements: readonly Statement[];
  /** Each table once, the first of its name since any drop, with what every ALTER TABLE adds. */
  tables: ReadonlyMap<NameKey, Table>;
}
