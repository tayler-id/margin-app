import { sqlOf } from "../../flavors/front-matter";
import { sqlBlocks } from "../blocks";
import type { Dialect } from "../dialects";
import type { NameKey, Span, Table } from "../model";
import { parseSchema } from "../parse";
import { nodesIn } from "./plans";
import type { ObservedSizes } from "./rule";
import { ownName } from "./walk";

export type { Live, LivePlan, ObservedSizes } from "./rule";

/** What a connection answered: the columns' names and each row's cells as text. */
export interface Rows {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly (string | null)[])[];
}

const text = (value: string): string => `'${value.replace(/'/g, "''")}'`;
/** A MySQL string, which reads a backslash as the start of an escape. */
const mysqlText = (value: string): string => `'${value.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;

/** A table's name split at its last dot outside quotes, with the quotes taken off each part. */
function parts(name: string): { space?: string; own: string } {
  let quoted = false;
  let at = -1;
  for (let index = 0; index < name.length; index += 1) {
    if (name[index] === '"') quoted = !quoted;
    else if (name[index] === "." && !quoted) at = index;
  }
  const bare = (part: string) => (part.length > 1 && part.startsWith('"') && part.endsWith('"') ? part.slice(1, -1).replaceAll('""', '"') : part);
  return at < 0 ? { own: bare(name) } : { space: bare(name.slice(0, at)), own: bare(name.slice(at + 1)) };
}
/** A table's name as the note writes it, with its schema and its quotes. */
const written = (note: string, table: Table): string => note.slice(table.nameSpan.from, table.nameSpan.to);

/**
 * The statement that asks a connection for the rows of the note's tables (M23.8). Each answer is
 * a row of the table's place in `tables` and its rows.
 *
 * PostgreSQL is asked once, for the estimate its planner keeps. `to_regclass` finds a table as a
 * query would and gives nothing for one that is not there. SQLite keeps no estimate, so it is
 * asked twice: which tables it holds, and with that answer as `held`, the count of each of the
 * note's tables among them, since a count of a table it lacks would fail the whole statement.
 */
export function sizesQuery(engine: string, note: string, tables: readonly Table[], held?: Rows): string | undefined {
  if (tables.length === 0) return undefined;
  if (engine === "postgresql") {
    const asked = tables.map((table, at) => `(${at}, to_regclass(${text(written(note, table))}))`).join(", ");
    return `SELECT t.at, c.reltuples::bigint FROM (VALUES ${asked}) AS t (at, id) JOIN pg_class c ON c.oid = t.id WHERE c.relkind IN ('r', 'p') ORDER BY t.at`;
  }
  if (engine === "mysql") {
    // InnoDB's TABLE_ROWS is an estimate, by the schema the note names or else the connection's own (M23.8).
    const asked = tables.map((table, at) => {
      const { space, own } = parts(table.name);
      const fields = [String(at), space === undefined ? "NULL" : mysqlText(space), mysqlText(own)];
      return at === 0 ? `SELECT ${fields[0]} AS at, ${fields[1]} AS space, ${fields[2]} AS name` : `SELECT ${fields.join(", ")}`;
    });
    return `SELECT t.at, s.TABLE_ROWS FROM (${asked.join(" UNION ALL ")}) AS t JOIN information_schema.TABLES s ON s.TABLE_SCHEMA = COALESCE(t.space, DATABASE()) AND s.TABLE_NAME = t.name AND s.TABLE_TYPE = 'BASE TABLE' ORDER BY t.at`;
  }
  if (engine !== "sqlite") return undefined;
  if (held === undefined) return "SELECT name FROM sqlite_master WHERE type = 'table'";
  // SQLite compares a table's name without regard to case.
  const names = new Set(held.rows.map(([name]) => name?.toLowerCase()));
  const counts = tables.flatMap((table, at) => (names.has(ownName(table).toLowerCase()) ? [{ at, from: written(note, table) }] : []));
  return counts.length === 0 ? undefined : counts.map(({ at, from }, index) => `SELECT ${at}${index === 0 ? " AS at" : ""}, count(*) FROM ${from}`).join(" UNION ALL ");
}

/** What the answer to `sizesQuery` says. A row that names no table of the note, or holds no count, is passed over. */
export function sizesFrom(engine: string, tables: readonly Table[], reply: Rows, source: string): ObservedSizes {
  const rows = new Map<NameKey, number>();
  for (const [at, held] of reply.rows) {
    const table = typeof at === "string" && /^\d+$/.test(at) ? tables[Number(at)] : undefined;
    // PostgreSQL gives -1 for a table it has not analyzed, which is no number of rows.
    if (table && typeof held === "string" && /^\d+$/.test(held)) rows.set(table.key, Number(held));
  }
  return { source, exact: engine === "sqlite", rows, without: tables.filter(({ key }) => !rows.has(key)).map(({ name }) => name) };
}

/** Asks a connection for the rows of the note's tables, through `ask`, which runs one statement read-only. */
export async function readSizes(engine: string, note: string, tables: readonly Table[], source: string, ask: (sql: string) => Promise<Rows & { failure?: string }>): Promise<ObservedSizes | { problem: string }> {
  if (engine !== "postgresql" && engine !== "sqlite" && engine !== "mysql") return { problem: `Margin reads table sizes from PostgreSQL, SQLite and MySQL, and ${source} is none of them.` };
  const first = sizesQuery(engine, note, tables);
  if (first === undefined) return { problem: "This note defines no table to size." };
  let reply = await ask(first);
  if (reply.failure !== undefined) return { problem: reply.failure };
  if (engine === "sqlite") {
    const second = sizesQuery(engine, note, tables, reply);
    if (second === undefined) return sizesFrom(engine, tables, { columns: [], rows: [] }, source);
    reply = await ask(second);
    if (reply.failure !== undefined) return { problem: reply.failure };
  }
  return sizesFrom(engine, tables, reply, source);
}

const outside = "Put the caret in a statement in a sql block.";

/**
 * The one statement Run Plan explains: the one a selection holds, or the one at the caret. A caret
 * between two statements takes the one after it, and a caret after the last takes the last.
 */
export function statementAt(note: string, fallback: Dialect, from: number, to: number): { span: Span } | { problem: string } {
  const block = sqlBlocks(note).find((one) => one.from <= from && to <= one.to);
  if (!block) return { problem: outside };
  const inBlock = parseSchema(note, sqlOf(note, fallback).dialect).statements.filter(({ span }) => block.from <= span.from && span.to <= block.to);
  const touched = inBlock.filter(({ span }) => span.from < to && from < span.to);
  if (touched.length > 1) return { problem: "Select one statement. Run Plan explains one at a time." };
  const chosen = from === to ? (inBlock.find(({ span }) => span.from <= from && from <= span.to) ?? inBlock.find(({ span }) => from < span.from) ?? inBlock.at(-1)) : touched[0];
  if (!chosen) return { problem: outside };
  if (/^EXPLAIN\b/i.test(note.slice(chosen.span.from, chosen.span.to))) return { problem: "This statement is an EXPLAIN already. Run it with \u2318\u21e7\u21a9." };
  return { span: chosen.span };
}

/** Where a statement sent for its plan sits now: where it was, or else the one place the note holds its text. Undefined when its text is gone or is in two places (M23-P3.7). */
export function placeOf(note: string, sql: string, was: number): Span | undefined {
  if (note.startsWith(sql, was)) return { from: was, to: was + sql.length };
  const first = note.indexOf(sql);
  if (first < 0 || note.indexOf(sql, first + 1) >= 0) return undefined;
  return { from: first, to: first + sql.length };
}

/** The statement after EXPLAIN, alone and without its semicolon, since what follows a semicolon would run as itself. */
export function explainOf(sql: string, analyze: boolean): string {
  return `EXPLAIN (${analyze ? "ANALYZE, " : ""}FORMAT JSON) ${sql.trim().replace(/;$/, "").trimEnd()}`;
}

/** The plan in the reply to an EXPLAIN, which PostgreSQL gives as one cell, or nothing when the cell holds no plan. */
export function planFrom(reply: Rows): string | undefined {
  const cell = reply.rows[0]?.[0];
  return typeof cell === "string" && nodesIn(cell).length > 0 ? cell : undefined;
}
