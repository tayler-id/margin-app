import type { NameKey, Span } from "../model";
import type { Finding, Rule } from "./rule";
import { placedConstraints, tablesIn } from "./walk";

const article = (word: string): string => (word === "index" ? "an" : "a");

function finding(title: string, span: Span): Finding {
  return { rule: "duplicate-name", severity: "error", evidence: "structural", category: "name", title, explanation: "PostgreSQL refuses a second object of this name.", span };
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
    const types = new Map<NameKey, string>();
    const claim = (place: Map<NameKey, string>, key: NameKey, kind: string, name: string, span: Span): void => {
      const held = place.get(key);
      if (held) found.push(finding(`${name} is already ${article(held)} ${held}`, span));
      else place.set(key, kind);
    };
    for (const one of model.statements) {
      if (one.kind === "table") {
        const { key, name, nameSpan } = one.table;
        const before = found.length;
        claim(relations, key, "table", name, nameSpan);
        if (found.length === before) claim(types, key, "table", name, nameSpan);
      } else if (one.kind === "index" && one.index.name) {
        const { name, key, span } = one.index.name;
        claim(relations, indexKey(key, one.index.table.key), "index", name, span);
      } else if (one.kind === "enum") claim(types, one.key, "type", one.name, one.nameSpan);
    }
    for (const table of tablesIn(model)) {
      const seen = new Set<NameKey>();
      for (const { key, nameSpan } of table.columns) {
        if (seen.has(key)) found.push(finding(`${table.name} already has a column ${key}`, nameSpan));
        seen.add(key);
      }
    }
    const constraints = new Map<NameKey, Set<NameKey>>();
    for (const { constraint, owner } of placedConstraints(model)) {
      if (!constraint.name) continue;
      const seen = constraints.get(owner.key) ?? new Set<NameKey>();
      constraints.set(owner.key, seen);
      if (seen.has(constraint.name.key)) found.push(finding(`${owner.name} already has a constraint ${constraint.name.name}`, constraint.name.span));
      seen.add(constraint.name.key);
    }
    return found;
  },
};
