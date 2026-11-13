import type { NamingConvention } from "../config";
import type { NameRef } from "../model";
import { placedConstraints } from "../rules/walk";
import type { ReviewFinding, ReviewRule } from "./rule";
import { named, regclass } from "./walk";

const plain = /^[A-Za-z_][A-Za-z0-9_$]*$/;

export const namingMismatch: ReviewRule = {
  id: "naming-mismatch",
  category: "names",
  evidence: "structural",
  about: "A key's, a constraint's or an index's name that is not what the folder's naming gives.",
  explanation:
    "This folder's .margin/schema.json states how a primary key, a foreign key, a unique constraint, a check or an index is named. A name made another way is harder to find in an error message and harder to guess in a migration. Only a kind of name the file states is checked, and a check constraint's name is not, since its last part is yours to choose.",
  run({ note, model, naming }) {
    const found: ReviewFinding[] = [];
    const judge = (kind: keyof NamingConvention, name: NameRef | undefined, table: { name: string } | undefined, columns: readonly NameRef[], check: (written: string) => string): void => {
      const pattern = naming[kind];
      if (pattern === undefined || !name || !table) return;
      const wanted = named(pattern, table, columns);
      // A table or a column whose name is not one plain word makes a name the pattern cannot spell.
      if (!plain.test(wanted) || name.key === wanted.toLowerCase()) return;
      found.push({
        rule: "naming-mismatch",
        severity: "info",
        evidence: "structural",
        category: "names",
        title: `${name.name} would be ${wanted} by this folder's naming`,
        explanation: namingMismatch.explanation,
        span: name.span,
        fix: [{ from: name.span.from, to: name.span.to, insert: wanted }],
        check: check(name.key.replace(/'/g, "''")),
      });
    };
    for (const { constraint, table } of placedConstraints(model)) {
      if (!table || constraint.kind === "check" || constraint.kind === "exclude") continue;
      const kind = constraint.kind === "primaryKey" ? "pk" : constraint.kind === "foreignKey" ? "fk" : "unique";
      judge(kind, constraint.name, table, constraint.columns, (written) => `SELECT conname FROM pg_constraint WHERE conrelid = ${regclass(note, table)} AND conname = '${written}';`);
    }
    for (const one of model.statements) {
      if (one.kind !== "index") continue;
      const table = model.tables.get(one.index.table.key);
      const columns = one.index.parts.flatMap(({ column }) => (column ? [column] : []));
      // An index over an expression has no column for the pattern to name.
      if (!table || columns.length !== one.index.parts.length) continue;
      judge("index", one.index.name, table, columns, (written) => `SELECT c.relname FROM pg_class c JOIN pg_index i ON i.indexrelid = c.oid WHERE i.indrelid = ${regclass(note, table)} AND c.relname = '${written}';`);
    }
    return found.sort((a, b) => a.span.from - b.span.from);
  },
};
