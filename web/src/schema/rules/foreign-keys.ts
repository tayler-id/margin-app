import { canonicalType } from "../dialects";
import type { Finding, Rule } from "./rule";
import { placedConstraints, primaryKeyOf } from "./walk";

const columns = (count: number): string => `${count} column${count === 1 ? "" : "s"}`;

const textTypes = new Set(["text", "character varying", "character", "bpchar"]);

/** Types a foreign key can join with no cast. Text types share a form on disk. */
export function family(type: string): string {
  const name = canonicalType(type.replace(/^(?:public|pg_catalog)\./i, ""));
  return textTypes.has(name) ? "text" : name;
}

export const foreignKeyTypes: Rule = {
  id: "foreign-key-types",
  run(model) {
    const found: Finding[] = [];
    for (const { constraint, table } of placedConstraints(model)) {
      if (constraint.kind !== "foreignKey" || !table) continue;
      const target = model.tables.get(constraint.table.key);
      const references = constraint.refColumns.length > 0 ? constraint.refColumns : target && primaryKeyOf(target);
      if (!target || !references) continue;
      if (references.length !== constraint.columns.length) {
        found.push({ rule: "foreign-key-types", severity: "warning", evidence: "structural", category: "type", title: `This key has ${columns(constraint.columns.length)} and points at ${references.length}`, explanation: "A foreign key needs one referenced column for each of its own.", span: constraint.span });
        continue;
      }
      constraint.columns.forEach((reference, index) => {
        const own = table.columns.find(({ key }) => key === reference.key);
        const other = target.columns.find(({ key }) => key === references[index]?.key);
        if (!own || !other || family(own.type) === family(other.type)) return;
        found.push({ rule: "foreign-key-types", severity: "warning", evidence: "structural", category: "type", title: `${own.name} is ${own.type}, and ${target.name}.${other.name} is ${other.type}`, explanation: "A foreign key's columns should match the types they reference, or joins on them cast every row.", span: reference.span });
      });
    }
    return found;
  },
};
