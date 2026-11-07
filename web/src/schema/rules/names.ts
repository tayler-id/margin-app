import { dialectName } from "../dialects";
import type { Span } from "../model";
import type { Finding, Rule } from "./rule";
import { placedConstraints, tablesIn } from "./walk";

const encoder = new TextEncoder();

export const longName: Rule = {
  id: "long-name",
  run(model) {
    const limit = model.dialect.maxIdentifier;
    const found: Finding[] = [];
    const check = (name: string, span: Span): void => {
      // One UTF-16 unit is at most three bytes, so a short name needs no encoding.
      if (name.length * 3 <= limit) return;
      const longest = Math.max(...name.split(".").map((part) => encoder.encode(part).length));
      if (longest <= limit) return;
      found.push({ rule: "long-name", severity: "warning", evidence: "structural", category: "name", title: `This name is ${longest} bytes, and ${dialectName(model.dialect)} keeps ${limit}`, explanation: "PostgreSQL cuts a longer name without an error, so two long names can become one.", span });
    };
    for (const table of tablesIn(model)) {
      check(table.name, table.nameSpan);
      for (const column of table.columns) check(column.name, column.nameSpan);
    }
    for (const { constraint } of placedConstraints(model)) if (constraint.name) check(constraint.name.name, constraint.name.span);
    for (const one of model.statements) {
      if (one.kind === "index" && one.index.name) check(one.index.name.name, one.index.name.span);
      if (one.kind === "enum") check(one.name, one.nameSpan);
    }
    return found;
  },
};
