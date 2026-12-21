import { defaultSchemaConfig } from "../config";
import type { NameRef, Table } from "../model";
import type { ReviewFinding, ReviewRule } from "./rule";
import { indexesOf, indexName, regclass, settledTables, sized } from "./walk";

/** Whether `leading`, an index's or a key's columns in order, starts with `columns` in any order. */
function leads(leading: readonly (NameRef | undefined)[], columns: readonly NameRef[]): boolean {
  const first = leading.slice(0, columns.length);
  return first.length === columns.length && columns.every(({ key }) => first.some((each) => each?.key === key));
}

export const foreignKeyNoIndex: ReviewRule = {
  id: "foreign-key-no-index",
  category: "indexes",
  evidence: "inferred",
  about: "A foreign key in PostgreSQL whose columns no index starts with.",
  explanation:
    "PostgreSQL has an index on the key a foreign key points at, since that key is a primary key or a unique constraint, and makes none for the columns that point. Without one, a delete in the referenced table reads the whole referencing table to look for rows that point at the row going. An index that starts with the foreign key's columns answers that from the index, and a join between the two tables can use it too.",
  run(input) {
    const { note, model, naming } = input;
    if (model.dialect.id !== "postgresql") return [];
    const settled = new Set(settledTables(model));
    const found: ReviewFinding[] = [];
    for (const one of model.statements) {
      const table: Table | undefined = one.kind === "table" ? model.tables.get(one.table.key) : one.kind === "alter" ? model.tables.get(one.table.key) : undefined;
      if (!table || !settled.has(table) || (one.kind !== "table" && one.kind !== "alter")) continue;
      for (const key of one.kind === "table" ? one.table.constraints : one.constraints) {
        if (key.kind !== "foreignKey") continue;
        const { columns } = key;
        // A partial index covers some rows only, and a key's check may need any of them.
        const indexed =
          indexesOf(model, table).some((index) => index.where === undefined && leads(index.parts.map(({ column }) => column), columns)) ||
          table.constraints.some((each) => (each.kind === "primaryKey" || each.kind === "unique") && leads(each.columns, columns));
        if (indexed) continue;
        const name = indexName(naming.index ?? defaultSchemaConfig.naming.index, table, columns, model.dialect.maxIdentifier);
        const written = columns.map(({ name: column }) => column).join(", ");
        const size = sized(input, table);
        found.push({
          rule: "foreign-key-no-index",
          severity: size.severity,
          evidence: "inferred",
          category: "indexes",
          title: `${table.name}.${columns.length === 1 ? written : `(${written})`} references ${key.table.name} and has no index${size.said}`,
          explanation: foreignKeyNoIndex.explanation,
          span: key.span,
          fix: [{ from: one.span.to, to: one.span.to, insert: `\nCREATE INDEX ${name} ON ${note.slice(table.nameSpan.from, table.nameSpan.to)} (${columns.map(({ span }) => note.slice(span.from, span.to)).join(", ")});` }],
          check: `SELECT k.conname AS key_without_index FROM pg_constraint k WHERE k.conrelid = ${regclass(note, table)} AND k.contype = 'f' AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = k.conrelid AND i.indpred IS NULL AND (i.indkey::int2[])[0:cardinality(k.conkey) - 1] @> k.conkey);`,
        });
      }
    }
    return found;
  },
};
