import type { ReviewRule } from "./rule";
import { indexesOf, nullable, regclass, settledTables } from "./walk";

export const noPrimaryKey: ReviewRule = {
  id: "no-primary-key",
  category: "keys",
  evidence: "structural",
  about: "A table with no primary key.",
  explanation:
    "Without a primary key nothing says which columns tell two rows apart, so two rows can be alike in every column, and then one cannot be changed or removed without the other. Another table can reference this one only through a unique constraint. Once the table is in a publication, PostgreSQL refuses its updates and deletes until it has a key or a replica identity. Give the table a key, such as a column that counts up or a uuid, when no column of its own is unique and never changes.",
  run({ note, model }) {
    return settledTables(model)
      .filter((table) => !table.constraints.some(({ kind }) => kind === "primaryKey"))
      .map((table) => ({
        rule: "no-primary-key",
        severity: "warning",
        evidence: "structural",
        category: "keys",
        title: `${table.name} has no primary key`,
        explanation: noPrimaryKey.explanation,
        span: table.nameSpan,
        check: `SELECT c.oid::regclass AS table_without_key FROM pg_class c WHERE c.oid = ${regclass(note, table)} AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'p');`,
      }));
  },
};

export const uniqueNullable: ReviewRule = {
  id: "unique-nullable",
  category: "keys",
  evidence: "structural",
  about: "A unique constraint or a unique index over a column that can be null.",
  explanation:
    "PostgreSQL takes two nulls for two different values, so a unique column that can be null takes any number of rows with no value. If every row must have one, add NOT NULL. If a row may have none and only one row may be like that, PostgreSQL 15 and later take UNIQUE NULLS NOT DISTINCT, which refuses the second. If many rows with no value are what you mean, nothing needs to change.",
  run({ note, model }) {
    return settledTables(model).flatMap((table) => {
      const keys = [
        ...table.constraints.flatMap((each) => (each.kind === "unique" && !each.nullsNotDistinct ? [{ columns: each.columns, span: each.span }] : [])),
        // A partial index says which rows it covers. Of an index's parts only a plain column can be asked whether it takes null.
        ...indexesOf(model, table).flatMap((index) => (index.unique && index.where === undefined && !index.nullsNotDistinct ? [{ columns: index.parts.flatMap(({ column }) => (column ? [column] : [])), span: index.span }] : [])),
      ];
      return keys.flatMap(({ columns, span }) => {
        const open = columns.filter(({ key }) => table.columns.some((column) => column.key === key && nullable(table, column)));
        if (open.length === 0) return [];
        const names = open.map(({ name }) => `${table.name}.${name}`);
        return [
          {
            rule: "unique-nullable" as const,
            severity: "info" as const,
            evidence: "structural" as const,
            category: "keys" as const,
            title: `${names.join(" and ")} ${open.length === 1 ? "is" : "are"} unique and can be null`,
            explanation: uniqueNullable.explanation,
            span,
            check: `SELECT i.indexrelid::regclass AS unique_index, a.attname AS nullable_column FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey::int2[]) WHERE i.indrelid = ${regclass(note, table)} AND i.indisunique AND NOT i.indisprimary AND i.indpred IS NULL${model.dialect.version >= 15 ? " AND NOT i.indnullsnotdistinct" : ""} AND NOT a.attnotnull;`,
          },
        ];
      });
    });
  },
};
