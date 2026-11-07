import { dialectName, firstVersion, hasFeature, hasType, typeArrivesLater, type Feature } from "../dialects";
import type { NameKey, SchemaModel, Span } from "../model";
import type { Finding, Rule } from "./rule";
import { declaredUnread, placedConstraints, tablesIn } from "./walk";

export const unknownType: Rule = {
  id: "unknown-type",
  run(model) {
    const { types, hasExtension } = declaredUnread(model.statements);
    if (hasExtension) return [];
    const declared = new Set<string>(types);
    for (const one of model.statements) if (one.kind === "enum") declared.add(one.key);
    for (const key of model.tables.keys()) declared.add(key);
    const found: Finding[] = [];
    for (const table of tablesIn(model)) {
      for (const { type, typeSpan } of table.columns) {
        const base = type.toLowerCase().replace(/(?:\[\])+$/, "");
        if (base.includes(".") || hasType(model.dialect, type) || typeArrivesLater(model.dialect, type) !== undefined || declared.has(base as NameKey)) continue;
        found.push({ rule: "unknown-type", severity: "warning", evidence: "structural", category: "type", title: `${dialectName(model.dialect)} has no type ${type}`, explanation: "No built-in type or type in this note has this name.", span: typeSpan });
      }
    }
    return found;
  },
};

function finding(model: SchemaModel, what: string, first: number, span: Span): Finding {
  return { rule: "newer-feature", severity: "error", evidence: "structural", category: "version", title: `${what} came in PostgreSQL ${first}, and this note is ${dialectName(model.dialect)}`, explanation: "Set `sql:` in the front matter to a version that has it, or leave it out.", span };
}

export const newerFeature: Rule = {
  id: "newer-feature",
  run(model) {
    const found: Finding[] = [];
    const needs = (feature: Feature, what: string, span: Span | undefined): void => {
      const first = firstVersion(model.dialect, feature);
      if (span && first !== undefined && !hasFeature(model.dialect, feature)) found.push(finding(model, what, first, span));
    };
    for (const { constraint } of placedConstraints(model)) {
      if (constraint.kind === "unique") needs("nullsNotDistinct", "NULLS NOT DISTINCT", constraint.nullsNotDistinctSpan);
    }
    for (const one of model.statements) {
      if (one.kind === "index") needs("nullsNotDistinct", "NULLS NOT DISTINCT", one.index.nullsNotDistinctSpan);
    }
    for (const table of tablesIn(model)) {
      for (const { type, typeSpan, extra, span } of table.columns) {
        const first = typeArrivesLater(model.dialect, type);
        if (first !== undefined) found.push(finding(model, type, first, typeSpan));
        if (/\bCOMPRESSION\b/i.test(extra ?? "")) needs("columnCompression", "COMPRESSION", span);
      }
    }
    return found;
  },
};
