import type { Column, Index, SchemaModel, Table } from "../model";
import { declaredUnread } from "../rules/walk";
import type { ReviewInput } from "./rule";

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

/** A count of rows or of kilobytes as people write one. PostgreSQL 18 gives a node's rows with decimals. */
export const count = (value: number): string => Math.round(value).toLocaleString("en-US");

/** Above this many expected rows, a finding that depends on a table's size is a warning. */
const large = 100000;

/**
 * What a table's size makes of a finding that depends on it: a warning that says the number it
 * went by and where the number is from, or the note it was. A connection's number goes before the
 * note's own (M23.8), since it is the table as it is. An empty table says nothing against what
 * the note expects of it, so a connection's 0 leaves the note's number in force.
 */
export function sized({ workload, observed }: Pick<ReviewInput, "workload" | "observed">, table: Table): { severity: "info" | "warning"; said: string } {
  const held = observed?.rows.get(table.key);
  if (observed && held !== undefined && held > 0) return held > large ? { severity: "warning", said: `, and ${observed.source} holds ${observed.exact ? "" : "about "}${count(held)} rows in ${table.name}` } : { severity: "info", said: "" };
  const expected = workload?.get(table.key);
  return expected !== undefined && expected > large ? { severity: "warning", said: `, and this note expects ${count(expected)} rows in ${table.name}` } : { severity: "info", said: "" };
}

/** A table's own name, without the schema before it: the part after the last dot outside quotes, so a quoted name with a dot in it stays whole (M23-P3.3). */
export function ownName(table: { name: string }): string {
  let quoted = false;
  let start = 0;
  for (let at = 0; at < table.name.length; at += 1) {
    if (table.name[at] === '"') quoted = !quoted;
    else if (table.name[at] === "." && !quoted) start = at + 1;
  }
  const own = table.name.slice(start);
  return own.length > 1 && own.startsWith('"') && own.endsWith('"') ? own.slice(1, -1).replaceAll('""', '"') : own;
}

/** Eight hex digits of FNV-1a, so two names cut to one length stay apart. */
function hashOf(text: string): string {
  let hash = 0x811c9dc5;
  for (const character of text) hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

/** A name by one of the convention's patterns. `column` stands for every column of a key or an index, joined as the patterns join words. */
export function named(pattern: string, table: { name: string }, columns: readonly { name: string }[] = []): string {
  return pattern.replace(/\{(\w+)\}/g, (_, part: string) => (part === "table" ? ownName(table) : part === "column" ? columns.map(({ name }) => name).join("_") : ""));
}

/**
 * The name a fix gives its index: by the pattern, with a character no plain name holds turned to an
 * underscore, and cut at `limit` with a hash of the whole, as PostgreSQL would cut it silently and
 * two cut names could meet (M23-P3.3, P3.5).
 */
export function indexName(pattern: string, table: { name: string }, columns: readonly { name: string }[], limit: number): string {
  const name = named(pattern, { name: ownName(table).replace(/[^\p{L}\p{N}_$]/gu, "_") }, columns);
  return name.length > limit ? `${name.slice(0, limit - 9)}_${hashOf(name)}` : name;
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
