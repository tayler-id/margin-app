import type { NameKey, Table } from "../model";
import type { ReviewRule } from "./rule";
import { regclass } from "./walk";

/** A delete may reach this many tables below the one it starts in before the rule speaks. */
const deepest = 2;

export const cascadeDepth: ReviewRule = {
  id: "cascade-depth",
  category: "deletes",
  evidence: "structural",
  about: "An ON DELETE CASCADE that reaches more than two tables below the one a delete starts in.",
  explanation:
    "One DELETE on the first table removes rows in every table down the chain, in one transaction, with nothing in the statement to say so. A long chain makes a small delete slow and a wrong one hard to see until the rows are gone. Break the chain where the rows have a life of their own: ON DELETE RESTRICT makes the caller remove them first, and SET NULL keeps them.",
  run({ note, model }) {
    // Each table's children: the tables whose rows go when one of its rows goes.
    const children = new Map<NameKey, Table[]>();
    const fed = new Set<NameKey>();
    for (const table of model.tables.values()) {
      for (const key of table.constraints) {
        if (key.kind !== "foreignKey" || key.onDelete !== "CASCADE" || key.table.key === table.key || !model.tables.has(key.table.key)) continue;
        children.set(key.table.key, [...(children.get(key.table.key) ?? []), table]);
        fed.add(table.key);
      }
    }
    /** The longest way down from `table`, never through a table twice. */
    const longest = (table: Table, above: ReadonlySet<NameKey>): Table[] => {
      let best: Table[] = [];
      for (const child of children.get(table.key) ?? []) {
        if (above.has(child.key)) continue;
        const below = [child, ...longest(child, new Set([...above, child.key]))];
        if (below.length > best.length) best = below;
      }
      return best;
    };
    // A table a cascade feeds is part of a chain that starts higher up, and is told there.
    return [...model.tables.values()]
      .filter((table) => !fed.has(table.key))
      .flatMap((table) => {
        const chain = longest(table, new Set([table.key]));
        const last = chain.at(-1);
        if (chain.length <= deepest || !last) return [];
        const through = chain.slice(0, -1).map(({ name }) => name);
        return [
          {
            rule: "cascade-depth" as const,
            severity: "warning" as const,
            evidence: "structural" as const,
            category: "deletes" as const,
            title: `A delete from ${table.name} cascades through ${through.slice(0, -1).join(", ")}${through.length > 1 ? " and " : ""}${through.at(-1) ?? ""} to ${last.name}`,
            explanation: cascadeDepth.explanation,
            span: table.nameSpan,
            check: `WITH RECURSIVE reached AS (SELECT k.conrelid AS child, 1 AS depth, ARRAY[k.confrelid, k.conrelid] AS path FROM pg_constraint k WHERE k.contype = 'f' AND k.confdeltype = 'c' AND k.confrelid = ${regclass(note, table)} UNION ALL SELECT k.conrelid, r.depth + 1, r.path || k.conrelid FROM reached r JOIN pg_constraint k ON k.confrelid = r.child AND k.contype = 'f' AND k.confdeltype = 'c' WHERE k.conrelid <> ALL (r.path)) SELECT child::regclass AS reached_table, depth FROM reached WHERE depth > ${deepest};`,
          },
        ];
      });
  },
};
