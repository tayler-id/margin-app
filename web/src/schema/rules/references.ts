import type { NameKey, NameRef, SchemaModel, Span, Table } from "../model";
import type { Finding, Rule } from "./rule";
import { closedColumns, declaredUnread, placedConstraints, primaryKeyOf } from "./walk";

function missingTableFinding({ name, span }: NameRef): Finding {
  return { rule: "missing-table", severity: "warning", evidence: "structural", category: "reference", title: `No table named ${name}`, explanation: `This note has no table named ${name}, so Margin cannot check this reference.`, span };
}

export const missingTable: Rule = {
  id: "missing-table",
  run(model) {
    const { relations, schemas, hasSearchPath } = declaredUnread(model.statements);
    const tables = [...model.tables.keys()];
    const used = new Set<string>(schemas);
    for (const key of tables) if (key.includes(".")) used.add(key.slice(0, key.lastIndexOf(".")));
    const known = (key: NameKey): boolean => {
      if (model.tables.has(key) || relations.has(key)) return true;
      // A schema the note never touches lives elsewhere, so a table in it is no mistake.
      if (key.includes(".")) return !used.has(key.slice(0, key.lastIndexOf(".")));
      return hasSearchPath && tables.some((table) => table.endsWith(`.${key}`));
    };
    const found: Finding[] = [];
    for (const one of model.statements) {
      if (one.kind === "index" && !known(one.index.table.key)) found.push(missingTableFinding(one.index.table));
      if (one.kind === "alter" && !known(one.table.key)) found.push(missingTableFinding(one.table));
    }
    for (const { constraint } of placedConstraints(model)) {
      if (constraint.kind === "foreignKey" && !known(constraint.table.key)) found.push(missingTableFinding(constraint.table));
    }
    return found;
  },
};

function missingColumnFinding(table: string, column: string, span: Span): Finding {
  return { rule: "missing-column", severity: "error", evidence: "structural", category: "reference", title: `${table} has no column ${column}`, explanation: `Nothing in this note gives ${table} a column named ${column}.`, span };
}

function absent(model: SchemaModel, table: Table, names: readonly NameRef[]): Finding[] {
  const columns = closedColumns(model, table);
  if (!columns) return [];
  return names.filter(({ key }) => !columns.has(key)).map(({ name, span }) => missingColumnFinding(table.name, name, span));
}

function foreignTarget(model: SchemaModel, table: NameRef, refColumns: readonly NameRef[]): Finding[] {
  const target = model.tables.get(table.key);
  if (!target) return [];
  if (refColumns.length > 0) return absent(model, target, refColumns);
  if (primaryKeyOf(target) || !closedColumns(model, target)) return [];
  return [{ rule: "missing-column", severity: "error", evidence: "structural", category: "reference", title: `${target.name} has no primary key`, explanation: `A foreign key with no column list points at the primary key of ${target.name}, and it has none.`, span: table.span }];
}

export const missingColumn: Rule = {
  id: "missing-column",
  run(model) {
    const found: Finding[] = [];
    for (const { constraint, table } of placedConstraints(model)) {
      if (table && (constraint.kind === "primaryKey" || constraint.kind === "unique" || constraint.kind === "foreignKey")) found.push(...absent(model, table, constraint.columns));
      if (constraint.kind === "foreignKey") found.push(...foreignTarget(model, constraint.table, constraint.refColumns));
    }
    for (const one of model.statements) {
      if (one.kind !== "index") continue;
      const table = model.tables.get(one.index.table.key);
      if (!table) continue;
      const named = one.index.parts.flatMap(({ column }) => (column ? [column] : []));
      found.push(...absent(model, table, [...named, ...(one.index.include ?? [])]));
    }
    return found;
  },
};
