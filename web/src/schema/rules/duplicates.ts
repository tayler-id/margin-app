import type { Column, Constraint, NameKey, Span } from "../model";
import type { Finding, Rule } from "./rule";

const article = (word: string): string => (word === "index" ? "an" : "a");

function finding(title: string, span: Span, explanation = "PostgreSQL refuses a second object of this name."): Finding {
  return { rule: "duplicate-name", severity: "error", evidence: "structural", category: "name", title, explanation, span };
}

/** An index lives in its table's schema, whatever its own name says. */
function indexKey(name: NameKey, table: NameKey): NameKey {
  const dot = table.lastIndexOf(".");
  return (dot === -1 ? name : `${table.slice(0, dot)}.${name}`) as NameKey;
}

export const duplicateName: Rule = {
  id: "duplicate-name",
  run(model) {
    const found: Finding[] = [];
    // A table takes a name as a relation and as a row type, an index as a relation, and an enum as a type.
    const relations = new Map<NameKey, string>();
    // MySQL keeps an index's name per table, apart from its tables' names (M51.F1).
    const mysql = model.dialect.id === "mysql";
    const tableIndexes = new Set<string>();
    const types = new Map<NameKey, string>();
    const constraintNames = new Map<NameKey, Set<NameKey>>();
    const claim = (place: Map<NameKey, string>, key: NameKey, kind: string, name: string, span: Span): boolean => {
      const held = place.get(key);
      if (held) found.push(finding(`${name} is already ${article(held)} ${held}`, span));
      else place.set(key, kind);
      return !held;
    };
    const names = (owner: { name: string; key: NameKey }, list: readonly Constraint[]): void => {
      const seen = constraintNames.get(owner.key) ?? new Set<NameKey>();
      constraintNames.set(owner.key, seen);
      for (const { name } of list) {
        if (!name) continue;
        if (seen.has(name.key)) found.push(finding(`${owner.name} already has a constraint ${name.name}`, name.span));
        seen.add(name.key);
      }
    };
    const columns = (table: string, list: readonly Column[]): void => {
      const seen = new Set<NameKey>();
      for (const { key, nameSpan } of list) {
        if (seen.has(key)) found.push(finding(`${table} already has a column ${key}`, nameSpan));
        seen.add(key);
      }
    };
    for (const one of model.statements) {
      if (one.kind === "table") {
        const { key, name, nameSpan, ifNotExists } = one.table;
        // PostgreSQL skips the whole statement, so nothing in it can clash.
        if (ifNotExists && relations.has(key)) continue;
        if (claim(relations, key, "table", name, nameSpan)) claim(types, key, "table", name, nameSpan);
        constraintNames.delete(key);
        names(one.table, one.table.constraints);
        columns(name, one.table.columns);
      } else if (one.kind === "index" && one.index.name && mysql) {
        const { name, key, span } = one.index.name;
        const place = `${one.index.table.key}\u0000${key}`;
        if (tableIndexes.has(place)) found.push(finding(`${one.index.table.name} already has an index ${name}`, span, "MySQL refuses a second index of this name on one table."));
        tableIndexes.add(place);
      } else if (one.kind === "index" && one.index.name) {
        const { name, key, span } = one.index.name;
        const place = indexKey(key, one.index.table.key);
        if (!(one.index.ifNotExists && relations.has(place))) claim(relations, place, "index", name, span);
      } else if (one.kind === "enum") {
        claim(types, one.key, "type", one.name, one.nameSpan);
      } else if (one.kind === "alter") {
        names(one.table, one.constraints);
      } else if (one.kind === "drop") {
        for (const { key } of one.names) {
          if (one.what !== "type") relations.delete(key);
          if (one.what !== "index") types.delete(key);
        }
      }
    }
    return found;
  },
};
