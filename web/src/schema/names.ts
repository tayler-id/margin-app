import { lex, type Token } from "./lexer";
import type { Column, Constraint, NameKey, NameRef, SchemaModel, Span, Table } from "./model";
import { keyOf } from "./parse";

/** What a name in a sql block names: a table, or one of a table's columns. */
export type Target = { readonly kind: "table"; readonly table: Table } | { readonly kind: "column"; readonly table: Table; readonly column: Column };

/** What a hover shows: the name, then one line for each column of a table or each fact about a column. */
export interface Description {
  readonly title: string;
  readonly lines: readonly string[];
}

/** The name at a place in the note, where it is defined, and every place it is written. */
export interface Named {
  readonly target: Target;
  readonly span: Span;
  readonly definition: Span | null;
  readonly references: readonly Span[];
}

/** One place a table's or a column's name is written. */
interface Use {
  readonly span: Span;
  readonly table: NameKey;
  readonly column?: NameKey;
  readonly defines: boolean;
}

const columnsIn = (table: NameKey, refs: readonly NameRef[]): Use[] => refs.map((ref) => ({ span: ref.span, table, column: ref.key, defines: false }));

function constraintUses(table: NameKey, constraints: readonly Constraint[]): Use[] {
  return constraints.flatMap((each): Use[] => {
    if (each.kind === "primaryKey" || each.kind === "unique") return columnsIn(table, each.columns);
    if (each.kind !== "foreignKey") return [];
    return [...columnsIn(table, each.columns), { span: each.table.span, table: each.table.key, defines: false }, ...columnsIn(each.table.key, each.refColumns)];
  });
}

/** `COMMENT ON TABLE name` names a table, and `COMMENT ON COLUMN table.column` a table and one of its columns. Any other comment names neither. */
function commentUses(target: string, at: number): Use[] {
  const [kind, ...names] = lex(target).filter((token) => token.kind === "word" || token.kind === "quoted");
  const what = kind?.kind === "word" ? kind.text.toUpperCase() : "";
  const spanOf = (tokens: readonly Token[]): Span => ({ from: at + (tokens[0]?.from ?? 0), to: at + (tokens.at(-1)?.to ?? 0) });
  if (what === "TABLE" && names.length > 0) return [{ span: spanOf(names), table: keyOf(names), defines: false }];
  const column = names.at(-1);
  if (what !== "COLUMN" || names.length < 2 || !column) return [];
  const table = names.slice(0, -1);
  return [
    { span: spanOf(table), table: keyOf(table), defines: false },
    { span: spanOf([column]), table: keyOf(table), column: keyOf([column]), defines: false },
  ];
}

/** Every place the note's statements write a table's or a column's name, in note order. */
function usesOf(model: SchemaModel): Use[] {
  const defined = (table: NameKey, columns: readonly Column[]): Use[] => columns.map((column) => ({ span: column.nameSpan, table, column: column.key, defines: true }));
  const uses = model.statements.flatMap((one): Use[] => {
    if (one.kind === "table") return [{ span: one.table.nameSpan, table: one.table.key, defines: true }, ...defined(one.table.key, one.table.columns), ...constraintUses(one.table.key, one.table.constraints)];
    if (one.kind === "alter") return [{ span: one.table.span, table: one.table.key, defines: false }, ...defined(one.table.key, one.columns), ...constraintUses(one.table.key, one.constraints)];
    if (one.kind === "drop") return one.what === "table" ? one.names.map((name) => ({ span: name.span, table: name.key, defines: false })) : [];
    if (one.kind === "comment") return commentUses(one.target, one.targetFrom);
    if (one.kind !== "index") return [];
    const { table, parts, include = [] } = one.index;
    return [{ span: table.span, table: table.key, defines: false }, ...columnsIn(table.key, [...parts.flatMap(({ column }) => (column ? [column] : [])), ...include])];
  });
  // A column's own PRIMARY KEY names the column at its definition, so that place comes twice. The definition is the one kept.
  const ordered = uses.sort((one, other) => one.span.from - other.span.from || Number(other.defines) - Number(one.defines));
  return ordered.filter((use, at) => ordered[at - 1]?.span.from !== use.span.from);
}

/** Every place the reader took for a name, of any table or column. */
export function useSpans(model: SchemaModel): Span[] {
  return usesOf(model).map(({ span }) => span);
}

/** Every place the note writes a table's name, or the name of one of its columns, whether or not the note defines the table (M22.5). */
export function usesNamed(model: SchemaModel, table: NameKey, column?: NameKey): Span[] {
  return usesOf(model)
    .filter((use) => use.table === table && use.column === column)
    .map(({ span }) => span);
}

/** The table or column named at `pos`, or null where no name is, or where the note has no such table or column. */
export function nameAt(model: SchemaModel, pos: number): Named | null {
  const uses = usesOf(model);
  const use = uses.find(({ span }) => span.from <= pos && pos <= span.to);
  const table = use && model.tables.get(use.table);
  if (!use || !table) return null;
  const column = table.columns.find(({ key }) => key === use.column);
  if (use.column !== undefined && !column) return null;
  const same = uses.filter((each) => each.table === use.table && each.column === use.column);
  return { target: column ? { kind: "column", table, column } : { kind: "table", table }, span: use.span, definition: same.find(({ defines }) => defines)?.span ?? null, references: same.map(({ span }) => span) };
}

const typeOf = (column: Column): string => (column.params.length > 0 ? `${column.type}(${column.params.join(", ")})` : column.type);
const listed = (refs: readonly NameRef[]): string => refs.map(({ name }) => name).join(", ");

/** A table as its columns and their types. A column as its type, then each thing the table says about it. */
export function describe(target: Target): Description {
  if (target.kind === "table") return { title: target.table.name, lines: target.table.columns.map((column) => `${column.name} ${typeOf(column)}`) };
  const { table, column } = target;
  const holds = (refs: readonly NameRef[]): boolean => refs.some(({ key }) => key === column.key);
  const keyed = (word: string, refs: readonly NameRef[]): string => (refs.length > 1 ? `${word} (${listed(refs)})` : word);
  const constraints = table.constraints.flatMap((each): string[] => {
    if (each.kind === "primaryKey" && holds(each.columns)) return [keyed("PRIMARY KEY", each.columns)];
    if (each.kind === "unique" && holds(each.columns)) return [keyed("UNIQUE", each.columns)];
    if (each.kind !== "foreignKey" || !holds(each.columns)) return [];
    const target = each.refColumns.length > 0 ? `${each.table.name} (${listed(each.refColumns)})` : each.table.name;
    return [`REFERENCES ${target}${each.onDelete ? ` ON DELETE ${each.onDelete}` : ""}${each.onUpdate ? ` ON UPDATE ${each.onUpdate}` : ""}`];
  });
  // A primary key is never null, and the parser says so for one written on the column but not for one written on the table. PRIMARY KEY says it either way.
  const inKey = table.constraints.some((each) => each.kind === "primaryKey" && holds(each.columns));
  const own = [...(column.notNull && !inKey ? ["NOT NULL"] : []), ...(column.default === undefined ? [] : [`DEFAULT ${column.default}`]), ...(column.generated === undefined ? [] : [column.generated])];
  return { title: `${table.name}.${column.name}`, lines: [typeOf(column), ...own, ...constraints] };
}

/** The first lines of a long table, with a last line that says how many more there are, so a hover stays small. */
export function capped(lines: readonly string[], limit = 12): string[] {
  return lines.length <= limit ? [...lines] : [...lines.slice(0, limit - 1), `and ${lines.length - limit + 1} more`];
}
