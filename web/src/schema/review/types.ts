import type { Column, NameKey, Table } from "../model";
import { family } from "../rules/foreign-keys";
import type { ReviewRule } from "./rule";

export const mixedTypes: ReviewRule = {
  id: "mixed-types",
  category: "types",
  evidence: "inferred",
  about: "Columns of one name with different types in different tables.",
  explanation:
    "Two columns of one name most often hold the same thing. When their types differ, a value from one may not fit the other, and PostgreSQL refuses a join or a foreign key between two types it cannot compare, such as uuid and bigint, until one side is cast. Give them one type, or two names if they are two things.",
  run({ model }) {
    const named = new Map<NameKey, { table: Table; column: Column }[]>();
    for (const table of model.tables.values()) for (const column of table.columns) named.set(column.key, [...(named.get(column.key) ?? []), { table, column }]);
    return [...named.values()].flatMap((uses) => {
      const first = uses[0];
      // The first table to write the name sets what it is, and the first to differ is where the finding goes.
      const other = first && uses.find(({ column }) => family(column.type) !== family(first.column.type));
      if (!first || !other) return [];
      const kinds = new Map<string, { table: Table; column: Column }>();
      for (const use of uses) if (!kinds.has(family(use.column.type))) kinds.set(family(use.column.type), use);
      const said = [...kinds.values()].map(({ table, column }) => `${column.type} in ${table.name}`);
      return [
        {
          rule: "mixed-types" as const,
          severity: "info" as const,
          evidence: "inferred" as const,
          category: "types" as const,
          title: `${first.column.name} is ${said.slice(0, -1).join(", ")} and ${said.at(-1) ?? ""}`,
          explanation: mixedTypes.explanation,
          span: other.column.typeSpan,
          check: `SELECT column_name, string_agg(DISTINCT data_type, ', ') AS types FROM information_schema.columns WHERE column_name = '${other.column.key.replace(/'/g, "''")}' AND table_schema NOT IN ('pg_catalog', 'information_schema') GROUP BY column_name HAVING count(DISTINCT CASE WHEN data_type IN ('text', 'character varying', 'character') THEN 'text' ELSE data_type END) > 1;`,
        },
      ];
    });
  },
};
