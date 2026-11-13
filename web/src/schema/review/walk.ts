import type { Column, Index, SchemaModel, Table } from "../model";
import { declaredUnread } from "../rules/walk";

/** A table's name as the note writes it, as the string PostgreSQL's regclass reads, so a schema and quotes carry over. */
export function regclass(note: string, table: Table): string {
  return `'${note.slice(table.nameSpan.from, table.nameSpan.to).replace(/'/g, "''")}'::regclass`;
}

/**
 * The tables a rule can speak about. A table that takes columns or keys from a parent, and one an
 * `ALTER TABLE` Margin keeps as written has touched, may hold what the note does not show.
 */
export function settledTables(model: SchemaModel): readonly Table[] {
  const { altered } = declaredUnread(model.statements);
  return [...model.tables.values()].filter((table) => !altered.has(table.key) && !(table.options && /\b(?:INHERITS|PARTITION\s+OF)\b/i.test(table.options)));
}

/** A table's own name, without the schema before it. */
export const ownName = (table: { name: string }): string => table.name.split(".").at(-1) ?? table.name;

/** A name by one of the convention's patterns. `column` stands for every column of a key or an index, joined as the patterns join words. */
export function named(pattern: string, table: { name: string }, columns: readonly { name: string }[] = []): string {
  return pattern.replace(/\{(\w+)\}/g, (_, part: string) => (part === "table" ? ownName(table) : part === "column" ? columns.map(({ name }) => name).join("_") : ""));
}

/** Whether a column can hold null. A primary key's cannot, nor can one that counts up by itself. */
export function nullable(table: Table, column: Column): boolean {
  if (column.notNull || /serial$/i.test(column.type) || /\bas identity\b/i.test(column.generated ?? "")) return false;
  return !table.constraints.some((each) => each.kind === "primaryKey" && each.columns.some(({ key }) => key === column.key));
}

/** A table's indexes, as the note's `CREATE INDEX` statements give them. */
export function indexesOf(model: SchemaModel, table: Table): readonly Index[] {
  return model.statements.flatMap((one) => (one.kind === "index" && one.index.table.key === table.key ? [one.index] : []));
}
