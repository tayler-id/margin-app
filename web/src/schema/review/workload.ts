import { load } from "js-yaml";
import { frontMatterOf } from "../../flavors/front-matter";
import { lex } from "../lexer";
import type { NameKey } from "../model";
import { keyOf } from "../parse";

/** A TOML line that gives a bare or a quoted name a number, with a comment after it or none. */
const tomlRows = /^[ \t]*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))[ \t]*=[ \t]*([0-9][0-9_]*(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)[ \t]*(?:#.*)?$/;

/**
 * The rows a note expects in each table, from `workload:` in its front matter (M23.4), under the
 * table's name as SQL folds it, so `Orders` and `public.orders` are `orders`. What is no count of
 * rows is passed over, and so is a workload that is no list of tables.
 */
export function workloadOf(note: string): ReadonlyMap<NameKey, number> {
  const sizes = new Map<NameKey, number>();
  const front = frontMatterOf(note);
  if (!front) return sizes;
  const put = (name: string, rows: unknown): void => {
    const parts = lex(name).filter(({ kind }) => kind === "word" || kind === "quoted");
    // YAML reads 1_000_000 as text, where TOML reads it as a number (M23-P3.1).
    const counted = typeof rows === "string" && /^[0-9][0-9_]*(?:\.[0-9]+)?$/.test(rows) ? Number(rows.replaceAll("_", "")) : rows;
    if (typeof counted !== "number" || !Number.isFinite(counted) || counted < 0 || parts.length === 0) return;
    sizes.set(keyOf(parts), Math.round(counted));
  };
  if (front.kind === "yaml") {
    let data: unknown;
    try {
      data = load(front.body);
    } catch {
      return sizes;
    }
    const workload = typeof data === "object" && data !== null ? (data as Record<string, unknown>).workload : undefined;
    // A list has numbers for names, which are no table's, so it gives nothing.
    if (typeof workload === "object" && workload !== null) for (const [name, rows] of Object.entries(workload)) put(name, rows);
    return sizes;
  }
  // TOML: the lines under [workload], as far as the next table's header.
  const lines = front.body.split(/\r?\n/);
  const start = lines.findIndex((line) => /^[ \t]*\[workload\][ \t]*(?:#.*)?$/.test(line));
  for (const line of start < 0 ? [] : lines.slice(start + 1)) {
    if (/^[ \t]*\[/.test(line)) break;
    const match = tomlRows.exec(line);
    // A quoted key with a space can only be one name, which SQL writes in quotes (M23-P3.2).
    const quotedKey = match?.[1] ?? match?.[2];
    const name = quotedKey !== undefined && /\s/.test(quotedKey) ? `"${quotedKey.replaceAll('"', '""')}"` : (quotedKey ?? match?.[3] ?? "");
    if (match) put(name, Number((match[4] ?? "").replaceAll("_", "")));
  }
  return sizes;
}
