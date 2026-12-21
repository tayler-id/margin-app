import { readable, sqlBlocks } from "./blocks";
import { strongest, type Classified } from "./classify";

export interface QueryTarget {
  name: string;
  engine: string;
  environment: "development" | "test" | "production";
  allowWrites: boolean;
}

export type RunPlan = { kind: "run" } | { kind: "refused"; reason: string } | { kind: "ask"; operations: readonly string[]; effects: string; typeName: boolean };

const described = ({ operation, tables }: Classified): string => (tables.length > 0 ? `${operation} on ${tables.join(", ")}` : operation);

function effectsOf(changing: readonly Classified[]): string {
  if (changing.some(({ cls }) => cls === "unknown")) return "Margin cannot tell what this does.";
  return strongest(changing) === "schema" ? "This changes the schema, and Margin cannot undo it." : "This changes rows, and Margin cannot undo it.";
}

/** What a run does next (SPEC "Databases"). This decides when to ask, and the database still enforces read-only. */
export function planRun(statements: readonly Classified[], target: QueryTarget): RunPlan {
  if (statements.length === 0) return { kind: "refused", reason: "This block has nothing to run." };
  const changing = statements.filter(({ cls }) => cls !== "read");
  const first = changing[0];
  if (!first) return { kind: "run" };
  if (!target.allowWrites) {
    // The database holds a read-only connection to read-only, so what Margin cannot classify runs and the database says no to a write (M27-P3-2).
    const known = changing.find(({ cls }) => cls !== "unknown");
    if (!known) return { kind: "run" };
    return { kind: "refused", reason: `${target.name} is read-only, so Margin did not run ${described(known)}.` };
  }
  return { kind: "ask", operations: changing.map(described), effects: effectsOf(changing), typeName: target.environment === "production" };
}

/** A selection inside a block, or the whole block around a caret. Nothing outside a block ever runs. */
export function sqlToRun(note: string, from: number, to: number): string | undefined {
  const block = sqlBlocks(note).find((one) => one.from <= from && to <= one.to);
  if (!block) return undefined;
  const text = readable(note);
  return from === to ? text.slice(block.from, block.to) : text.slice(from, to);
}
