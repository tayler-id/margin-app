import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { defaultDialect, sqliteDialect } from "../dialects";
import type { NameKey, Table } from "../model";
import { parseSchema } from "../parse";
import { reviewedNote } from "./index";
import { explainOf, planFrom, readSizes, sizesFrom, sizesQuery, statementAt, type Rows } from "./live";
import { estimatePlan, plainPlan } from "./plan-fixtures";
import { reviewRows } from "./rows";

// M23.8: what a connection gives Review. A table's rows from the database in place of the note's
// workload, and a plan fetched for a statement of the note.

const fence = (text: string, lang = "sql"): string => "```" + lang + "\n" + text + "\n```\n";
const shop = fence(
  'CREATE TABLE users (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE app."Sign Ups" (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE "it\'s" (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL REFERENCES users (id)\n);',
);
const tablesOf = (note: string, dialect = defaultDialect): Table[] => [...parseSchema(note, dialect).tables.values()];
const reply = (rows: (string | null)[][]): Rows => ({ columns: ["at", "rows"], rows });

test("PostgreSQL is asked for its estimate of each of the note's tables by the name the note writes, in one statement", () => {
  expect(sizesQuery("postgresql", shop, tablesOf(shop))).toBe(
    "SELECT t.at, c.reltuples::bigint FROM (VALUES (0, to_regclass('users')), (1, to_regclass('app.\"Sign Ups\"')), (2, to_regclass('\"it''s\"')), (3, to_regclass('orders'))) AS t (at, id) JOIN pg_class c ON c.oid = t.id WHERE c.relkind IN ('r', 'p') ORDER BY t.at",
  );
  // A note with no table has nothing to ask, and nor has an engine Margin reads no sizes from.
  expect(sizesQuery("postgresql", "# Empty\n", [])).toBeUndefined();
  expect(sizesQuery("oracle", shop, tablesOf(shop))).toBeUndefined();
});

// M23.8's MySQL half: Read Table Sizes said MySQL was not read.
test("MySQL is asked for its estimate of each table, in the schema the note names or else the connection's own", async () => {
  expect(sizesQuery("mysql", shop, tablesOf(shop))).toBe(
    "SELECT t.at, s.TABLE_ROWS FROM (SELECT 0 AS at, NULL AS space, 'users' AS name UNION ALL SELECT 1, 'app', 'Sign Ups' UNION ALL SELECT 2, NULL, 'it''s' UNION ALL SELECT 3, NULL, 'orders') AS t JOIN information_schema.TABLES s ON s.TABLE_SCHEMA = COALESCE(t.space, DATABASE()) AND s.TABLE_NAME = t.name AND s.TABLE_TYPE = 'BASE TABLE' ORDER BY t.at",
  );
  const sizes = sizesFrom("mysql", tablesOf(shop), reply([["0", "12"], ["3", "2400000"]]), "shop");
  expect(sizes).toMatchObject({ source: "shop", exact: false, without: ["app.Sign Ups", "it's"] });
  const read = await readSizes("mysql", shop, tablesOf(shop), "shop", async () => reply([["0", "12"]]));
  expect("problem" in read ? read.problem : [...read.rows]).toEqual([["users", 12]]);
  const other = await readSizes("oracle", shop, tablesOf(shop), "legacy", async () => reply([]));
  expect(other).toEqual({ problem: "Margin reads table sizes from PostgreSQL, SQLite and MySQL, and legacy is none of them." });
});

// `make sql-live` runs this file with MARGIN_WRITE_SQL_LIVE set, so a real MySQL answers the query the page writes.
test("the MySQL sizes query can be written out for a real MySQL to answer", () => {
  const dir = process.env.MARGIN_WRITE_SQL_LIVE;
  if (dir === undefined || dir === "") return;
  mkdirSync(dir, { recursive: true });
  const note = fence("CREATE TABLE users (id integer PRIMARY KEY);\nCREATE TABLE orders (id integer PRIMARY KEY);\nCREATE TABLE logs (id integer PRIMARY KEY);");
  writeFileSync(join(dir, "sizes.mysql.sql"), "CREATE TABLE users (id INT PRIMARY KEY);\nCREATE TABLE orders (id INT PRIMARY KEY);\nINSERT INTO users VALUES (1), (2), (3);\nINSERT INTO orders VALUES (1), (2);\nANALYZE TABLE users, orders;\n");
  // MySQL keeps its statistics a day by default, so the check asks for them fresh.
  writeFileSync(join(dir, "sizes.mysql.check"), `SET SESSION information_schema_stats_expiry = 0;\n${sizesQuery("mysql", note, tablesOf(note))};\n`);
  writeFileSync(join(dir, "sizes.mysql.expect"), "0\t3\n1\t2\n");
});

test("PostgreSQL's reply gives each table its rows as an estimate, and a table it lacks or has not analyzed has none", () => {
  // No row for app."Sign Ups", which the database lacks, and -1 for "it's", which it has not analyzed.
  const sizes = sizesFrom("postgresql", tablesOf(shop), reply([["0", "12"], ["2", "-1"], ["3", "2400000"]]), "staging");
  expect([...sizes.rows]).toEqual([
    ["users", 12],
    ["orders", 2400000],
  ]);
  expect(sizes).toMatchObject({ source: "staging", exact: false, without: ["app.Sign Ups", "it's"] });
  // What is no row of the shape asked for is passed over.
  expect([...sizesFrom("postgresql", tablesOf(shop), reply([["9", "5"], ["x", "5"], ["0", null], ["1", "many"], ["3", "7"]]), "staging").rows]).toEqual([["orders", 7]]);
});

test("SQLite is asked which of the note's tables it holds, and then for the count of each of those", () => {
  const note = fence('CREATE TABLE Users (id integer PRIMARY KEY);\nCREATE TABLE "Order Items" (id integer PRIMARY KEY);\nCREATE TABLE logs (id integer);');
  const tables = tablesOf(note, sqliteDialect);
  expect(sizesQuery("sqlite", note, tables)).toBe("SELECT name FROM sqlite_master WHERE type = 'table'");
  // SQLite compares a table's name without regard to case, and the file has no logs.
  const held: Rows = { columns: ["name"], rows: [["users"], ["Order Items"], ["sqlite_sequence"]] };
  expect(sizesQuery("sqlite", note, tables, held)).toBe('SELECT 0 AS at, count(*) FROM Users UNION ALL SELECT 1, count(*) FROM "Order Items"');
  expect(sizesQuery("sqlite", note, tables, { columns: ["name"], rows: [] })).toBeUndefined();
  const sizes = sizesFrom("sqlite", tables, reply([["0", "3"], ["1", "250000"]]), "probe");
  expect([...sizes.rows]).toEqual([
    ["users", 3],
    ["Order Items", 250000],
  ]);
  expect(sizes).toMatchObject({ source: "probe", exact: true, without: ["logs"] });
});

test("reading sizes asks in turn and stops at the first answer that failed", async () => {
  const note = fence("CREATE TABLE users (id integer PRIMARY KEY);\nCREATE TABLE logs (id integer);");
  const tables = tablesOf(note, sqliteDialect);
  const asked: string[] = [];
  const answers: (Rows & { failure?: string })[] = [{ columns: ["name"], rows: [["users"]] }, reply([["0", "41"]])];
  const sizes = await readSizes("sqlite", note, tables, "probe", async (sql) => {
    asked.push(sql);
    return answers[asked.length - 1] ?? reply([]);
  });
  expect(asked).toEqual(["SELECT name FROM sqlite_master WHERE type = 'table'", "SELECT 0 AS at, count(*) FROM users"]);
  expect("problem" in sizes ? sizes.problem : [...sizes.rows]).toEqual([["users", 41]]);
  // A file that holds none of the note's tables is asked once.
  asked.length = 0;
  const none = await readSizes("sqlite", note, tables, "probe", async (sql) => {
    asked.push(sql);
    return { columns: ["name"], rows: [] };
  });
  expect(asked).toHaveLength(1);
  expect("problem" in none ? none.problem : none.without).toEqual(["users", "logs"]);
  expect(await readSizes("postgresql", note, tables, "staging", async () => ({ columns: [], rows: [], failure: "The server did not answer." }))).toEqual({ problem: "The server did not answer." });
  expect(await readSizes("oracle", note, tables, "legacy", async () => reply([]))).toEqual({ problem: "Margin reads table sizes from PostgreSQL, SQLite and MySQL, and legacy is none of them." });
  expect(await readSizes("postgresql", "# Empty\n", [], "staging", async () => reply([]))).toEqual({ problem: "This note defines no table to size." });
});

const sizedNote = "---\nworkload:\n  orders: 500000\n  users: 900000\n---\n" + fence("CREATE TABLE users (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL REFERENCES users (id)\n);\nSELECT id FROM orders WHERE user_id = 7;");
const titles = (note: string, live: Parameters<typeof reviewedNote>[3]) => reviewedNote(note, defaultDialect, {}, live).findings.map(({ severity, title }) => `${severity}: ${title}`);

test("a table's rows from a connection take the place of the note's workload, and the finding names where they came from", () => {
  expect(titles(sizedNote, {})).toEqual(["warning: orders.user_id references users and has no index, and this note expects 500,000 rows in orders", "warning: orders.user_id is filtered on, and no index starts with it, and this note expects 500,000 rows in orders"]);
  const observed = (rows: [string, number][], exact: boolean) => ({ observed: { source: "staging", exact, rows: new Map(rows.map(([name, held]) => [name as NameKey, held])), without: [] } });
  // An estimate says about, and a count does not.
  expect(titles(sizedNote, observed([["orders", 2400000]], false))).toEqual([
    "warning: orders.user_id references users and has no index, and staging holds about 2,400,000 rows in orders",
    "warning: orders.user_id is filtered on, and no index starts with it, and staging holds about 2,400,000 rows in orders",
  ]);
  expect(titles(sizedNote, observed([["orders", 2400000]], true))[0]).toBe("warning: orders.user_id references users and has no index, and staging holds 2,400,000 rows in orders");
  // The database's small number wins over the note's large one, so the finding is a note again.
  expect(titles(sizedNote, observed([["orders", 40]], true))).toEqual(["info: orders.user_id references users and has no index", "info: orders.user_id is filtered on, and no index starts with it"]);
  // An empty table says nothing against what the note expects of it, so 0 does not take the place of the note's number.
  expect(titles(sizedNote, observed([["orders", 0]], true))[0]).toBe("warning: orders.user_id references users and has no index, and this note expects 500,000 rows in orders");
  // A table the connection gave no number for keeps what the note expects.
  expect(titles(sizedNote, observed([["users", 5]], true))[0]).toBe("warning: orders.user_id references users and has no index, and this note expects 500,000 rows in orders");
});

const queries = "# Orders\n\n" + fence("CREATE TABLE orders (id bigint PRIMARY KEY, user_id bigint, note text);\nCREATE INDEX idx_orders_user_id ON orders (user_id);\n\nSELECT id FROM orders\nWHERE note = 'late';\nUPDATE orders SET note = 'x' WHERE id = 7; DELETE FROM orders WHERE id = 8;\n");

test("Run Plan takes the one statement at the caret, or the one the selection holds", () => {
  const at = (text: string, offset = 0): number => queries.indexOf(text) + offset;
  const select = "SELECT id FROM orders\nWHERE note = 'late';";
  const sql = (from: number, to = from) => {
    const found = statementAt(queries, defaultDialect, from, to);
    return "problem" in found ? found.problem : queries.slice(found.span.from, found.span.to);
  };
  expect(sql(at("WHERE note"))).toBe(select);
  expect(sql(at("SELECT id"))).toBe(select);
  // Right after its semicolon the caret is still that statement's, and on the empty line above it the next one's.
  expect(sql(at("'late';", 7))).toBe(select);
  expect(sql(at("\nSELECT id"))).toBe(select);
  expect(sql(at("DELETE", 3))).toBe("DELETE FROM orders WHERE id = 8;");
  // On the empty line after the last statement there is none after the caret, so it is the last.
  expect(sql(queries.lastIndexOf("\n```"))).toBe("DELETE FROM orders WHERE id = 8;");
  expect(sql(at("UPDATE"), at("id = 7;", 7))).toBe("UPDATE orders SET note = 'x' WHERE id = 7;");
  expect(sql(at("UPDATE"), at("id = 8;", 7))).toBe("Select one statement. Run Plan explains one at a time.");
  expect(sql(at("# Orders", 2))).toBe("Put the caret in a statement in a sql block.");
  expect(sql(queries.length)).toBe("Put the caret in a statement in a sql block.");
  const explained = "# Plans\n\n" + fence("EXPLAIN SELECT 1;");
  expect(statementAt(explained, defaultDialect, explained.indexOf("SELECT"), explained.indexOf("SELECT"))).toEqual({ problem: "This statement is an EXPLAIN already. Run it with ⌘⇧↩." });
  const empty = "# Empty\n\n" + fence("");
  expect(statementAt(empty, defaultDialect, empty.indexOf("sql\n") + 4, empty.indexOf("sql\n") + 4)).toEqual({ problem: "Put the caret in a statement in a sql block." });
});

test("the statement goes after EXPLAIN alone, without its semicolon, and the reply's one cell is the plan", () => {
  expect(explainOf("SELECT id FROM orders\nWHERE note = 'late';", false)).toBe("EXPLAIN (FORMAT JSON) SELECT id FROM orders\nWHERE note = 'late'");
  expect(explainOf("SELECT 1 ;  \n", true)).toBe("EXPLAIN (ANALYZE, FORMAT JSON) SELECT 1");
  expect(explainOf("SELECT ';'", false)).toBe("EXPLAIN (FORMAT JSON) SELECT ';'");
  expect(planFrom({ columns: ["QUERY PLAN"], rows: [[plainPlan]] })).toBe(plainPlan);
  // A reply that is no plan gives none: no row, a null, text that is no JSON, and JSON of another shape.
  for (const rows of [[], [[null]], [["Seq Scan on orders"]], [['{"rows": 3}']], [["[]"]]]) expect(planFrom({ columns: ["QUERY PLAN"], rows })).toBeUndefined();
});

test("a plan fetched for a statement gives its findings on the statement, as observed on the connection", () => {
  const from = queries.indexOf("SELECT id");
  const span = { from, to: queries.indexOf("'late';") + 7 };
  const live = { plans: [{ text: plainPlan, sql: queries.slice(span.from, span.to), span, source: "staging" }] };
  const { findings, model } = reviewedNote(queries, defaultDialect, {}, live);
  const plans = findings.filter(({ category }) => category === "plans");
  expect(plans.map(({ rule, severity, evidence, title, source, span: at }) => ({ rule, severity, evidence, title, source, at: queries.slice(at.from, at.to) }))).toEqual([
    { rule: "plan-seq-scan-filter", severity: "info", evidence: "observed", title: "Seq Scan on orders reads every row and keeps those where (user_id = 7)", source: "staging", at: "SELECT id FROM orders\nWHERE note = 'late';" },
  ]);
  expect(model.statements.some((one) => one.span.from === span.from)).toBe(true);
  expect(reviewRows(queries, plans).map(({ group, lead, text, detail }) => [group, lead, text, detail])).toEqual([["Plans", "i Note", "Seq Scan on orders reads every row and keeps those where (user_id = 7)", "Observed on staging · line 7"]]);
  // A plan that measured gives the other rules their numbers.
  const measured = reviewedNote(queries, defaultDialect, {}, { plans: [{ text: estimatePlan, sql: "", span, source: "staging" }] }).findings.filter(({ category }) => category === "plans");
  expect(measured.map(({ rule }) => rule)).toContain("plan-row-estimate");
  expect(measured.every(({ source, span: at }) => source === "staging" && at.from === span.from)).toBe(true);
  // With no plan fetched the note has none, and a plan pasted into the note names no connection.
  expect(reviewedNote(queries, defaultDialect, {}).findings.filter(({ category }) => category === "plans")).toEqual([]);
  const pasted = reviewedNote(queries + "\n" + fence(plainPlan, "json"), defaultDialect, {}).findings.filter(({ category }) => category === "plans");
  expect(pasted.map(({ source }) => source)).toEqual([undefined]);
  expect(reviewRows(queries + "\n" + fence(plainPlan, "json"), pasted)[0]?.detail).toBe("Observed · line 17");
  // A comment above the statement dismisses the plan's finding, as it does any other of that statement's.
  const quiet = queries.replace("SELECT id", "-- margin-review: ignore plan-seq-scan-filter the table is small\nSELECT id");
  const moved = { from: quiet.indexOf("SELECT id"), to: quiet.indexOf("'late';") + 7 };
  expect(reviewedNote(quiet, defaultDialect, {}, { plans: [{ text: plainPlan, sql: "", span: moved, source: "staging" }] })).toMatchObject({ dismissed: 1 });
});
