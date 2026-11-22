import { canonicalType } from "./dialects";
import type { Column, Index, NameKey, SchemaModel } from "./model";
import type { Finding } from "./rules/rule";
import { closedColumns } from "./rules/walk";

export interface Comparison {
  /** What the note declares and the server does not hold as written. */
  findings: readonly Finding[];
  /** Tables the server holds and the note does not name, which have no place in the note to point at. */
  serverOnly: readonly string[];
}

/** MySQL keeps `unsigned` beside the type, in the column's extra words, and it changes what the column holds (M51.F2). */
const unsigned = ({ extra }: Column): boolean => /\bunsigned\b/i.test(extra ?? "");

const written = (column: Column): string => `${column.params.length > 0 ? `${column.type}(${column.params.join(",")})` : column.type}${unsigned(column) ? " unsigned" : ""}`;

/** Types compare by their canonical name, size and sign, so `int4` and `integer` are one type and `int unsigned` another. */
const sameType = (a: Column, b: Column): boolean => canonicalType(a.type) === canonicalType(b.type) && a.params.join(",").toLowerCase() === b.params.join(",").toLowerCase() && unsigned(a) === unsigned(b);

const indexesOf = (model: SchemaModel): Index[] => model.statements.flatMap((one) => (one.kind === "index" ? [one.index] : []));

/** An unnamed index is known by its table and the columns it covers. */
const shapeOf = ({ table, parts }: Index): string => `${table.key}(${parts.map(({ column, text }) => column?.key ?? text.toLowerCase()).join(",")})`;

/**
 * What differs between a note's schema and the one a connection's server holds (M27.11). The note
 * may hold part of a schema, so a table only the server has is listed apart, and a table whose
 * columns an ALTER the note cannot read may have changed is not checked column by column.
 */
export function compareSchemas(note: SchemaModel, server: SchemaModel, connection: string): Comparison {
  const findings: Finding[] = [];
  const found = (rule: Finding["rule"], category: Finding["category"], title: string, explanation: string, span: Finding["span"]) =>
    findings.push({ rule, severity: "warning", evidence: "observed", category, title, explanation, span });
  for (const [key, table] of note.tables) {
    const held = server.tables.get(key);
    if (!held) {
      found("server-missing-table", "reference", `${connection} has no table ${table.name}`, "The note declares this table, and the server holds none of that name.", table.nameSpan);
      continue;
    }
    if (!closedColumns(note, table)) continue;
    const columns = new Map<NameKey, Column>(held.columns.map((column) => [column.key, column]));
    for (const column of table.columns) {
      const other = columns.get(column.key);
      if (!other) found("server-missing-column", "reference", `${connection} has no column ${table.name}.${column.name}`, "The server's table has no column of this name.", column.nameSpan);
      else if (!sameType(column, other)) {
        found("server-type", "type", `${table.name}.${column.name} is ${written(column)} here and ${written(other)} on ${connection}`, "Types compare by name and size, so an alias such as int4 for integer counts as the same.", column.typeSpan);
      }
    }
  }
  const serverIndexes = indexesOf(server);
  // A MySQL index's name is its table's alone, so two tables may each hold a key of one name (M51.F1).
  const perTable = server.dialect.id === "mysql";
  const nameOf = (index: Index): string | undefined => (index.name ? (perTable ? `${index.table.key}.${index.name.key}` : index.name.key) : undefined);
  const names = new Set(serverIndexes.flatMap((index) => nameOf(index) ?? []));
  const shapes = new Set(serverIndexes.map(shapeOf));
  for (const index of indexesOf(note)) {
    const name = nameOf(index);
    if (name ? names.has(name) : shapes.has(shapeOf(index))) continue;
    const named = index.name ? `${index.name.name}${perTable ? ` on ${index.table.name}` : ""}` : `on ${shapeOf(index)}`;
    found("server-missing-index", "reference", `${connection} has no index ${named}`, "The server holds no index of this name.", index.name?.span ?? index.span);
  }
  const serverOnly = [...server.tables].filter(([key]) => !note.tables.has(key)).map(([, table]) => table.name);
  return { findings, serverOnly };
}
