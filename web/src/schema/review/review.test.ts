import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { defaultDialect, parseDialect, sqliteDialect } from "../dialects";
import { parseSchema } from "../parse";
import { reviewExamples } from "./examples";
import { reviewFixtures, type Expected } from "./fixtures";
import { estimatePlan, plainPlan } from "./plan-fixtures";
import { planNodes } from "./plans";
import { dismissEdit, fixPreview } from "./dismiss";
import { reviewedNote, reviewNote, reviewRules, reviewSchema } from "./index";
import { reviewRows } from "./rows";
import type { ReviewRuleId } from "./rule";
import { workloadOf } from "./workload";

const fence = (text: string, lang = "sql"): string => "```" + lang + "\n" + text + "\n```\n";

/** A rule's findings over a schema, each as where it is, what it says, its check, and the SQL once its fix is made. */
function found(rule: ReviewRuleId, text: string, naming = {}, lang = "sql", workload: Readonly<Record<string, number>> = {}): Expected[] {
  // The sizes go in as a note holds them, in its front matter.
  const sizes = Object.entries(workload);
  const front = sizes.length === 0 ? "" : `---\nworkload:\n${sizes.map(([table, rows]) => `  ${table}: ${rows}\n`).join("")}---\n`;
  const note = front + fence(text, lang);
  return reviewNote(note, defaultDialect, naming)
    .filter((each) => each.rule === rule)
    .map(({ span, severity, title, check, fix }) => {
      const fixed = fix && [...fix].sort((a, b) => b.from - a.from).reduce((text, { from, to, insert }) => text.slice(0, from) + insert + text.slice(to), note);
      return { at: note.slice(span.from, span.to), severity, title, ...(check === undefined ? {} : { check }), ...(fixed === undefined ? {} : { fixed: fixed.slice(front.length + 7, -5) }) };
    });
}

for (const fixture of reviewFixtures) {
  test(`${fixture.name} fires on its schema and says what it found`, () => {
    expect(found(fixture.rule, fixture.firing, fixture.naming, fixture.lang, fixture.workload)).toEqual(fixture.found);
  });
  test(`${fixture.name} stays quiet on a schema without the problem`, () => {
    expect(found(fixture.rule, fixture.quiet, fixture.naming, fixture.lang, fixture.workload)).toEqual([]);
  });
}

test("every rule has a fixture, a line that says what it looks for and an explanation", () => {
  // A rule's first fixture carries the rule's own id, and that is the one its page prints.
  expect(reviewRules.map(({ id }) => id).sort()).toEqual(reviewFixtures.filter(({ name, rule }) => name === rule).map(({ rule }) => rule).sort());
  expect(new Set(reviewFixtures.map(({ name }) => name)).size).toBe(reviewFixtures.length);
  for (const rule of reviewRules) {
    expect(rule.about.length, rule.id).toBeGreaterThan(10);
    expect(rule.explanation.length, rule.id).toBeGreaterThan(40);
  }
});

const titles = (rule: ReviewRuleId, sql: string, naming = {}): string[] => found(rule, sql, naming).map(({ title }) => title);

test("a rule says nothing about a table the note cannot settle", () => {
  // A child takes its parent's columns, and may take a key the note does not show.
  expect(titles("no-primary-key", "CREATE TABLE parent (id int PRIMARY KEY);\nCREATE TABLE child (n int) INHERITS (parent);")).toEqual([]);
  expect(titles("no-primary-key", "CREATE TABLE parent (id int PRIMARY KEY) PARTITION BY RANGE (id);\nCREATE TABLE part PARTITION OF parent FOR VALUES FROM (0) TO (9);")).toEqual([]);
  // An ALTER TABLE that Margin keeps as written may have given the table its key or its NOT NULL.
  expect(titles("no-primary-key", "CREATE TABLE t (id int);\nALTER TABLE t ADD PRIMARY KEY USING INDEX t_idx;")).toEqual([]);
  expect(titles("unique-nullable", "CREATE TABLE t (id int PRIMARY KEY, email text UNIQUE);\nALTER TABLE t ALTER COLUMN email SET NOT NULL;")).toEqual([]);
  expect(titles("foreign-key-no-index", "CREATE TABLE a (id int PRIMARY KEY);\nCREATE TABLE t (id int PRIMARY KEY, a_id int REFERENCES a (id));\nALTER TABLE t ENABLE ROW LEVEL SECURITY;")).toEqual([]);
  // Without the unread statement each of them speaks.
  expect(titles("no-primary-key", "CREATE TABLE t (id int);")).toEqual(["t has no primary key"]);
  expect(titles("unique-nullable", "CREATE TABLE t (id int PRIMARY KEY, email text UNIQUE);")).toEqual(["t.email is unique and can be null"]);
});

test("a column that cannot be null is no finding: a key's, one that counts up, and an identity", () => {
  expect(titles("unique-nullable", "CREATE TABLE t (a int, b bigserial UNIQUE, c int GENERATED ALWAYS AS IDENTITY UNIQUE, d int UNIQUE, PRIMARY KEY (a), UNIQUE (a));")).toEqual(["t.d is unique and can be null"]);
  // An index that is not unique promises nothing about nulls.
  expect(titles("unique-nullable", "CREATE TABLE t (id int PRIMARY KEY, email text);\nCREATE INDEX i ON t (email);")).toEqual([]);
  // An index over an expression has no column to ask about.
  expect(titles("unique-nullable", "CREATE TABLE t (id int PRIMARY KEY, email text);\nCREATE UNIQUE INDEX i ON t (lower(email));")).toEqual([]);
});

test("a key's own index and a table's primary key serve a foreign key that they start with", () => {
  const head = "CREATE TABLE a (id int PRIMARY KEY);\n";
  expect(titles("foreign-key-no-index", head + "CREATE TABLE t (a_id int REFERENCES a (id), n int, PRIMARY KEY (a_id, n));")).toEqual([]);
  expect(titles("foreign-key-no-index", head + "CREATE TABLE t (a_id int REFERENCES a (id), n int, PRIMARY KEY (n, a_id));")).toEqual(["t.a_id references a and has no index"]);
  // A key that an ALTER TABLE adds is found where it is written, and its index goes after that statement.
  const added = head + "CREATE TABLE t (id int PRIMARY KEY, a_id int);\nALTER TABLE t ADD CONSTRAINT fk_t_a_id FOREIGN KEY (a_id) REFERENCES a (id);\nCREATE TABLE last (id int PRIMARY KEY);";
  expect(found("foreign-key-no-index", added).map(({ at, fixed }) => [at, fixed])).toEqual([
    ["CONSTRAINT fk_t_a_id FOREIGN KEY (a_id) REFERENCES a (id)", added.replace("REFERENCES a (id);\nCREATE TABLE last", "REFERENCES a (id);\nCREATE INDEX idx_t_a_id ON t (a_id);\nCREATE TABLE last")],
  ]);
  // The index takes its name from the folder's naming when the file states one.
  expect(found("foreign-key-no-index", head + "CREATE TABLE t (id int PRIMARY KEY, a_id int REFERENCES a (id));", { index: "{table}_{column}_idx" })[0]?.fixed).toContain("CREATE INDEX t_a_id_idx ON t (a_id);");
});

test("a cascade that comes back to where it began is no chain, and of several ways down the longest is told", () => {
  const table = (name: string, parent?: string): string => `CREATE TABLE ${name} (id int PRIMARY KEY${parent ? `, up int REFERENCES ${parent} (id) ON DELETE CASCADE` : ""});`;
  expect(titles("cascade-depth", [table("r"), table("a", "r"), table("b", "a"), table("c", "b"), table("x", "r")].join("\n"))).toEqual(["A delete from r cascades through a and b to c"]);
  expect(titles("cascade-depth", [table("r"), table("a", "r"), table("b", "a"), table("c", "b"), table("d", "c")].join("\n"))).toEqual(["A delete from r cascades through a, b and c to d"]);
  // Two tables deep is the limit, and a key that only restricts ends a chain.
  expect(titles("cascade-depth", [table("r"), table("a", "r"), table("b", "a")].join("\n"))).toEqual([]);
  // A table that points at itself, a way back up the chain, and a parent the note does not hold each leave the chain as it is.
  const tree = [table("r"), "ALTER TABLE r ADD COLUMN parent int REFERENCES r (id) ON DELETE CASCADE;", table("a", "r"), table("b", "a"), table("c", "b")].join("\n");
  expect(titles("cascade-depth", tree)).toEqual(["A delete from r cascades through a and b to c"]);
  const back = [table("r"), table("a", "r"), table("b", "a"), table("c", "b"), "ALTER TABLE a ADD COLUMN c_id int REFERENCES c (id) ON DELETE CASCADE;"].join("\n");
  expect(titles("cascade-depth", back)).toEqual(["A delete from r cascades through a and b to c"]);
  expect(titles("cascade-depth", [table("a", "elsewhere"), table("b", "a"), table("c", "b"), table("d", "c")].join("\n"))).toEqual(["A delete from a cascades through b and c to d"]);
  const ring = "CREATE TABLE a (id int PRIMARY KEY, b_id int);\nCREATE TABLE b (id int PRIMARY KEY, a_id int REFERENCES a (id) ON DELETE CASCADE);\nALTER TABLE a ADD CONSTRAINT fk FOREIGN KEY (b_id) REFERENCES b (id) ON DELETE CASCADE;";
  expect(titles("cascade-depth", ring)).toEqual([]);
});

test("mixed types name each kind once in the order the note writes them, and the finding sits on the first that differs", () => {
  const sql = "CREATE TABLE t1 (x uuid);\nCREATE TABLE t2 (x uuid);\nCREATE TABLE t3 (x int8);\nCREATE TABLE t4 (x bigint);\nCREATE TABLE t5 (x text);";
  expect(found("mixed-types", sql).map(({ at, title }) => [at, title])).toEqual([["int8", "x is uuid in t1, int8 in t3 and text in t5"]]);
  // A size is not a type: numeric(10,2) and numeric(12,4) are one kind.
  expect(titles("mixed-types", "CREATE TABLE a (n numeric(10,2));\nCREATE TABLE b (n numeric(12,4));")).toEqual([]);
});

test("naming is checked for a kind the file states and no other, never for a check, and not where the pattern cannot spell the name", () => {
  const sql = 'CREATE TABLE users (id int, age int, CONSTRAINT users_pkey PRIMARY KEY (id), CONSTRAINT age_ok CHECK (age > 0));\nCREATE TABLE "Order Items" (id int, CONSTRAINT items_pkey PRIMARY KEY (id));\nCREATE INDEX users_age ON users (age);\nCREATE INDEX users_low ON users (lower(age::text));';
  expect(titles("naming-mismatch", sql)).toEqual([]);
  expect(titles("naming-mismatch", sql, { pk: "pk_{table}", unique: "uq_{table}_{column}", check: "ck_{table}_{rule}" })).toEqual(["users_pkey would be pk_users by this folder's naming"]);
  // A table in a schema is named by its own name.
  expect(titles("naming-mismatch", "CREATE SCHEMA app;\nCREATE TABLE app.users (id int, CONSTRAINT pk_users PRIMARY KEY (id));", { pk: "pk_{table}" })).toEqual([]);
  expect(titles("naming-mismatch", "CREATE SCHEMA app;\nCREATE TABLE app.users (id int, CONSTRAINT users_pkey PRIMARY KEY (id));", { pk: "pk_{table}" })).toEqual(["users_pkey would be pk_users by this folder's naming"]);
  expect(titles("naming-mismatch", sql, { index: "idx_{table}_{column}" })).toEqual(["users_age would be idx_users_age by this folder's naming"]);
  // A name is the same name however its letters are cased, as SQL reads it.
  expect(titles("naming-mismatch", "CREATE TABLE users (id int, CONSTRAINT PK_Users PRIMARY KEY (id));", { pk: "pk_{table}" })).toEqual([]);
});

test("a note that is not PostgreSQL gets no query, and nothing about a foreign key's index, which its database may make itself", () => {
  const note = fence("CREATE TABLE a (id int);\nCREATE TABLE b (id int PRIMARY KEY, a_id int REFERENCES a (id), email text UNIQUE);");
  const sqlite = reviewSchema({ note, model: parseSchema(note, sqliteDialect), naming: {} });
  expect(sqlite.map(({ rule, check }) => [rule, check])).toEqual([
    ["no-primary-key", undefined],
    ["unique-nullable", undefined],
  ]);
  const postgres = reviewSchema({ note, model: parseSchema(note, defaultDialect), naming: {} });
  expect(postgres.map(({ rule, check }) => [rule, typeof check])).toEqual([
    ["no-primary-key", "string"],
    ["foreign-key-no-index", "string"],
    ["unique-nullable", "string"],
  ]);
  // NULLS NOT DISTINCT came with PostgreSQL 15, so a query for 14 does not ask its catalog about it.
  const older = parseDialect("postgresql 14");
  if (!older) throw new Error("Margin holds PostgreSQL 14");
  const [before] = reviewSchema({ note, model: parseSchema(note, older), naming: {} }).filter(({ rule }) => rule === "unique-nullable");
  expect(before?.check).toBe(
    "SELECT i.indexrelid::regclass AS unique_index, a.attname AS nullable_column FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey::int2[]) WHERE i.indrelid = 'b'::regclass AND i.indisunique AND NOT i.indisprimary AND i.indpred IS NULL AND NOT a.attnotnull;",
  );
});

test("a finding's evidence is its rule's, and needs context where the note does not hold the table", () => {
  for (const { rule, firing, naming, lang } of reviewFixtures) {
    const note = fence(firing, lang);
    const evidence = reviewRules.find(({ id }) => id === rule)?.evidence;
    for (const each of reviewNote(note, defaultDialect, naming ?? {}).filter((one) => one.rule === rule)) {
      expect(each.evidence, each.title).toBe(each.title.startsWith("Cannot determine from the note") ? "needsContext" : evidence);
      expect(each.evidence === "observed", each.title).toBe(lang === "json");
    }
  }
});

const shop = "CREATE TABLE users (id bigint PRIMARY KEY, email text, active boolean);\nCREATE TABLE orders (id bigint PRIMARY KEY, user_id bigint, state text);\n";
const said = (rule: ReviewRuleId, query: string, naming = {}): string[][] => found(rule, shop + query, naming).map(({ at, title }) => [at, title]);

test("a write with no WHERE of its own is raised wherever it stands, and an INSERT's DO UPDATE is not one", () => {
  expect(said("write-no-where", "WITH gone AS (DELETE FROM ONLY users RETURNING id) SELECT count(*) FROM gone;")).toEqual([["DELETE", "This DELETE has no WHERE, so it removes every row of users"]]);
  expect(said("write-no-where", "UPDATE orders SET state = (SELECT 'x' WHERE 1 = 1);")).toEqual([["UPDATE", "This UPDATE has no WHERE, so it changes every row of orders"]]);
  expect(said("write-no-where", "INSERT INTO users (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET active = true;")).toEqual([]);
  expect(said("write-no-where", "delete from users where id = 1;")).toEqual([]);
});

test("= NULL after SET is an assignment, and anywhere else it is the comparison that is never true", () => {
  expect(said("equals-null", "UPDATE users SET email = NULL, active = NULL WHERE id = 1;")).toEqual([]);
  expect(said("equals-null", "INSERT INTO users (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET email = NULL;")).toEqual([]);
  expect(said("equals-null", "UPDATE users SET email = (SELECT email FROM users WHERE email = null);")).toEqual([["= null", "= NULL is never true, so this finds no row"]]);
  expect(said("equals-null", "SELECT CASE WHEN email != NULL THEN 1 END FROM users;")).toEqual([["!= NULL", "!= NULL is never true, so this finds no row"]]);
  expect(found("equals-null", shop + "SELECT id FROM users WHERE email != NULL;")[0]?.fixed).toBe(shop + "SELECT id FROM users WHERE email IS NOT NULL;");
  expect(said("equals-null", "SELECT id FROM users WHERE email IS NOT DISTINCT FROM NULL;")).toEqual([]);
  // Inside what SET assigns, a CASE's condition, a join's and what RETURNING gives are comparisons again.
  expect(said("equals-null", "UPDATE users SET active = CASE WHEN email = NULL THEN false END WHERE id = 1;")).toEqual([["= NULL", "= NULL is never true, so this finds no row"]]);
  expect(said("equals-null", "UPDATE users SET active = true FROM orders o JOIN users v ON v.email = NULL WHERE o.id = 1;")).toEqual([["= NULL", "= NULL is never true, so this finds no row"]]);
  expect(said("equals-null", "UPDATE users SET active = true RETURNING email = NULL;")).toEqual([["= NULL", "= NULL is never true, so this finds no row"]]);
});

test("NOT IN is raised for one plain column that can be null, and not when the subquery leaves the nulls out", () => {
  const title = "NOT IN over orders.user_id, which can be null, finds no row once one of them is null";
  expect(said("not-in-nullable", "SELECT id FROM users WHERE id NOT IN (SELECT o.user_id FROM orders o);")).toEqual([["NOT IN", title]]);
  expect(said("not-in-nullable", "SELECT id FROM users WHERE id not in (SELECT DISTINCT user_id FROM orders WHERE state = 'x');")).toEqual([["not in", title]]);
  expect(said("not-in-nullable", "SELECT id FROM users WHERE id NOT IN (SELECT user_id FROM orders WHERE user_id IS NOT NULL);")).toEqual([]);
  expect(said("not-in-nullable", "SELECT id FROM users WHERE id NOT IN (SELECT coalesce(user_id, 0) FROM orders);")).toEqual([]);
  expect(said("not-in-nullable", "SELECT id FROM users WHERE id NOT IN (SELECT 0 - user_id FROM orders);")).toEqual([]);
  expect(said("not-in-nullable", "SELECT id FROM users WHERE id NOT IN (SELECT id FROM orders);")).toEqual([]);
  expect(said("not-in-nullable", "SELECT id FROM users WHERE id IN (SELECT user_id FROM orders);")).toEqual([]);
  expect(said("not-in-nullable", "SELECT id FROM users WHERE id NOT IN (1, 2);")).toEqual([]);
  // A WITH's name and a view are tables to the query that the note cannot be asked about, so nothing is said of them.
  expect(said("not-in-nullable", "WITH o AS (SELECT user_id FROM orders) SELECT id FROM users WHERE id NOT IN (SELECT user_id FROM o);")).toEqual([]);
  expect(said("not-in-nullable", "CREATE VIEW open_orders AS SELECT user_id FROM orders;\nSELECT id FROM users WHERE id NOT IN (SELECT user_id FROM open_orders);")).toEqual([]);
});

test("a LIMIT, an OFFSET or a FETCH is judged by the ORDER BY of its own query, not of one inside or around it", () => {
  expect(said("limit-no-order", "SELECT * FROM (SELECT id FROM users LIMIT 5) s ORDER BY id;")).toEqual([["LIMIT", "LIMIT with no ORDER BY takes whichever rows come first"]]);
  expect(said("limit-no-order", "SELECT id, row_number() OVER (ORDER BY id) FROM users OFFSET 5;")).toEqual([["OFFSET", "OFFSET with no ORDER BY takes whichever rows come first"]]);
  expect(said("limit-no-order", "SELECT id FROM users FETCH FIRST 5 ROWS ONLY;")).toEqual([["FETCH", "FETCH with no ORDER BY takes whichever rows come first"]]);
  expect(said("limit-no-order", "SELECT id FROM users order by id limit 5;")).toEqual([]);
  expect(said("limit-no-order", "SELECT state FROM orders GROUP BY state LIMIT 5;")).toEqual([["LIMIT", "LIMIT with no ORDER BY takes whichever rows come first"]]);
  // In a statement that is no SELECT the word is a column's name.
  expect(said("limit-no-order", "UPDATE orders SET offset = 1 WHERE id = 1;")).toEqual([]);
  expect(said("limit-no-order", "SELECT id FROM users WHERE id IN (SELECT user_id FROM orders ORDER BY id LIMIT 3);")).toEqual([]);
});

test("a star in a select list is raised, and the fix is offered when it is the whole list over one table the note defines", () => {
  const every = "SELECT * takes every column, and any added later";
  expect(said("select-star", "SELECT u.* FROM users u JOIN orders o ON o.user_id = u.id;")).toEqual([["*", every]]);
  expect(found("select-star", shop + "SELECT u.* FROM users u JOIN orders o ON o.user_id = u.id;")[0]?.fixed).toBeUndefined();
  expect(found("select-star", shop + "SELECT DISTINCT * FROM users;").map(({ title, fixed }) => [title, fixed])).toEqual([["SELECT * takes every column of users, and any added later", undefined]]);
  expect(said("select-star", "SELECT id, * FROM orders;")).toEqual([["*", "SELECT * takes every column of orders, and any added later"]]);
  expect(found("select-star", shop + "SELECT * FROM payments;").map(({ title, fixed }) => [title, fixed])).toEqual([["SELECT * takes every column of payments, and any added later", undefined]]);
  // A star between two values multiplies them.
  expect(said("select-star", "SELECT 2 * 3;\nSELECT id * 2 FROM users;\nSELECT count(*), max(id) FROM users;")).toEqual([]);
  expect(said("select-star", "SELECT id FROM users WHERE id IN (SELECT * FROM orders);")).toEqual([["*", "SELECT * takes every column of orders, and any added later"]]);
});

test("a star over a WITH's query, a subquery or a function reads no table, and the fix is offered only for one table the note holds whole", () => {
  const every = "SELECT * takes every column, and any added later";
  const what = (text: string) => found("select-star", text).map(({ title, fixed }) => [title, fixed]);
  // A WITH's name hides a table of the same name, and the star reads what the WITH's query names.
  expect(said("select-star", "CREATE TABLE orders (id int PRIMARY KEY, a int, b int);\nWITH orders AS (SELECT 1 AS z) SELECT * FROM orders;")).toEqual([]);
  expect(said("select-star", "WITH x AS (SELECT 1 AS a) SELECT * FROM x;")).toEqual([]);
  expect(said("select-star", "WITH x AS (SELECT 1 AS a) SELECT x.* FROM x;")).toEqual([]);
  expect(said("select-star", "SELECT * FROM (SELECT 1 AS a) AS s;")).toEqual([]);
  expect(said("select-star", "SELECT s.* FROM (SELECT 1 AS a) AS s;")).toEqual([]);
  expect(said("select-star", "SELECT * FROM generate_series(1, 3) AS n;")).toEqual([]);
  // Beside a table the star still takes the table's columns, and the columns of the other are not the note's to list.
  const beside = "CREATE TABLE orders (id int PRIMARY KEY, a int);\n";
  expect(what(beside + "SELECT * FROM orders o, (SELECT 1 AS z) s;")).toEqual([[every, undefined]]);
  expect(what(beside + "SELECT * FROM orders o JOIN (SELECT 1 AS z) s ON true;")).toEqual([[every, undefined]]);
  expect(what(beside + "WITH x AS (SELECT 1 AS z) SELECT * FROM orders, x;")).toEqual([[every, undefined]]);
  expect(what(beside + "SELECT o.* FROM orders o, (SELECT 1 AS z) s;")).toEqual([[every, undefined]]);
  // A table that takes columns from a parent may hold more than the note shows, so its columns are not listed for it.
  expect(what("CREATE TABLE p (id int, a int);\nCREATE TABLE orders (b int) INHERITS (p);\nSELECT * FROM orders;")).toEqual([["SELECT * takes every column of orders, and any added later", undefined]]);
  // One table the note holds whole keeps its fix, with a schema, an alias and other clauses after it.
  expect(found("select-star", beside + "SELECT * FROM public.orders AS o WHERE o.id IN (1, 2) ORDER BY a, id;")[0]?.fixed).toBe(beside + "SELECT id, a FROM public.orders AS o WHERE o.id IN (1, 2) ORDER BY a, id;");
  // A comma after the FROM's own part is another clause's, with no WHERE between them.
  expect(found("select-star", beside + "SELECT * FROM orders ORDER BY a, id;")[0]?.fixed).toBe(beside + "SELECT id, a FROM orders ORDER BY a, id;");
  expect(found("select-star", beside + "SELECT * FROM orders UNION SELECT 1, 2;")[0]?.fixed).toBe(beside + "SELECT id, a FROM orders UNION SELECT 1, 2;");
});

test("a column is filtered or joined on wherever it is compared, on either side, and each is told once", () => {
  const filtered = (table: string, column: string): string => `${table}.${column} is filtered on, and no index starts with it`;
  expect(said("filter-no-index", "SELECT id FROM orders WHERE user_id = $1 AND user_id > 0;")).toEqual([["user_id", filtered("orders", "user_id")]]);
  expect(said("filter-no-index", "SELECT id FROM orders WHERE $1 = user_id;")).toEqual([["user_id", filtered("orders", "user_id")]]);
  expect(said("filter-no-index", "SELECT id FROM orders WHERE state IN ('a', 'b') AND id BETWEEN 1 AND 9;")).toEqual([["state", filtered("orders", "state")]]);
  expect(said("filter-no-index", "SELECT id FROM orders WHERE user_id BETWEEN 1 AND 9;")).toEqual([["user_id", filtered("orders", "user_id")]]);
  expect(said("filter-no-index", "SELECT id FROM orders WHERE user_id >= 5;")).toEqual([["user_id", filtered("orders", "user_id")]]);
  // What comes after the conditions is not one: a CASE in ORDER BY compares and filters nothing.
  expect(said("filter-no-index", "SELECT id FROM orders WHERE id > 5 ORDER BY CASE WHEN state = 'x' THEN 0 ELSE 1 END;")).toEqual([]);
  // A function on the right is no column, in a table the note defines or in one it does not.
  expect(said("filter-no-index", "SELECT 1 FROM payments WHERE 1 = abs(amount);")).toEqual([]);
  expect(said("filter-no-index", "SELECT id FROM orders WHERE state NOT IN ('a');")).toEqual([["state", filtered("orders", "state")]]);
  expect(said("filter-no-index", "DELETE FROM orders WHERE state = 'gone';")).toEqual([["state", filtered("orders", "state")]]);
  expect(said("filter-no-index", "UPDATE orders SET state = 'x' WHERE user_id = 1;")).toEqual([["user_id", filtered("orders", "user_id")]]);
  // A function around the column is another thing to index, and a key's own column is served.
  expect(said("filter-no-index", "SELECT id FROM users WHERE lower(email) = $1;\nSELECT email FROM users WHERE id = 1;")).toEqual([]);
  // A column of the outer query is found through the table the outer query names.
  expect(said("filter-no-index", "SELECT id FROM users u WHERE EXISTS (SELECT 1 FROM orders o WHERE o.user_id = u.id);")).toEqual([["o.user_id", filtered("orders", "user_id")]]);
  expect(said("filter-no-index", "SELECT id FROM users u WHERE EXISTS (SELECT 1 FROM orders o WHERE o.id = 1 AND u.email = 'x');")).toEqual([["u.email", filtered("users", "email")]]);
  // A bare name goes to the one table that has it, and a name both tables have goes to neither.
  expect(said("filter-no-index", "SELECT 1 FROM users JOIN orders ON user_id = users.id WHERE state = 'x' AND id = 1;")).toEqual([
    ["user_id", "orders.user_id is joined on, and no index starts with it"],
    ["state", filtered("orders", "state")],
  ]);
  const twins = "CREATE TABLE a (id int PRIMARY KEY, tag text);\nCREATE TABLE b (id int PRIMARY KEY, tag text);\nSELECT 1 FROM a JOIN b ON a.id = b.id WHERE tag = 'x';";
  expect(found("filter-no-index", twins)).toEqual([]);
  expect(said("filter-no-index", "SELECT 1 FROM (SELECT 1) s, orders o WHERE o.state = 'x';")).toEqual([["o.state", filtered("orders", "state")]]);
  expect(said("filter-no-index", "WITH o AS (SELECT state FROM orders) SELECT 1 FROM o WHERE state = 'x';")).toEqual([]);
  expect(said("filter-no-index", "WITH o (state) AS NOT MATERIALIZED (SELECT state FROM orders) SELECT 1 FROM o WHERE state = 'x';")).toEqual([]);
  // Tables in a list, a schema before a name on either side, and a function that gives rows.
  expect(said("filter-no-index", "SELECT 1 FROM users u, orders o WHERE o.user_id = u.id;")).toEqual([["o.user_id", filtered("orders", "user_id")]]);
  expect(said("filter-no-index", "SELECT 1 FROM public.orders WHERE public.orders.user_id = 1;\nSELECT 2 FROM orders WHERE 1 = public.orders.state;")).toEqual([
    ["orders.user_id", filtered("orders", "user_id")],
    ["orders.state", filtered("orders", "state")],
  ]);
  expect(said("filter-no-index", "SELECT 1 FROM generate_series(1, 3) AS n WHERE n = 1;\nSELECT 2 FROM (SELECT state FROM orders) s WHERE s.state = 'x';")).toEqual([]);
  // A table the note does not define is told once, at its name, for the first of its columns.
  expect(said("filter-no-index", "SELECT 1 FROM payments p WHERE TRUE = p.paid AND p.order_id = 1;")).toEqual([
    ["payments", "Cannot determine from the note whether an index serves payments.paid, since the note does not define payments"],
  ]);
});

test("an index serves a filter when it starts with the column and covers every row", () => {
  const query = "SELECT id FROM orders WHERE state = 'x';";
  const title = [["state", "orders.state is filtered on, and no index starts with it"]];
  expect(said("filter-no-index", "CREATE INDEX i ON orders (state, user_id);\n" + query)).toEqual([]);
  expect(said("filter-no-index", "CREATE INDEX i ON orders (user_id, state);\n" + query)).toEqual(title);
  expect(said("filter-no-index", "CREATE INDEX i ON orders (state) WHERE user_id > 0;\n" + query)).toEqual(title);
  expect(said("filter-no-index", "ALTER TABLE orders ADD CONSTRAINT uq UNIQUE (state);\n" + query)).toEqual([]);
  // The fix goes after the table's own statement, under the name the folder's naming gives it.
  expect(found("filter-no-index", shop + query, { index: "{table}_{column}_ix" })[0]?.fixed).toBe(shop.replace("state text);\n", "state text);\nCREATE INDEX orders_state_ix ON orders (state);\n") + query);
});

test("workload in front matter gives each table's expected rows, under the name as SQL folds it", () => {
  const sizes = (front: string): [string, number][] => [...workloadOf(front + "\n# Note\n")];
  expect(sizes('---\nsql: postgresql 16\nworkload:\n  Orders: 2000000\n  app."Order Items": 5e6\n  public.users: 12\n---')).toEqual([
    ["orders", 2000000],
    ["app.Order Items", 5000000],
    ["users", 12],
  ]);
  expect(sizes('+++\ntitle = "Shop"\ncount = 3\n\n[workload] # rows\norders = 2_000_000\n"app.users" = 12\n\n[other]\nlogins = 9\n+++')).toEqual([
    ["orders", 2000000],
    ["app.users", 12],
  ]);
  // What is no count of rows is passed over, and so is a workload that is no list of tables.
  expect(sizes("---\nworkload:\n  a: many\n  b: -5\n  c: 1.5\n  d: 0\n  e:\n    rows: 9\n  f: .inf\n  g: .nan\n---")).toEqual([
    ["c", 2],
    ["d", 0],
  ]);
  expect(sizes("---\nworkload: 2000000\n---")).toEqual([]);
  expect(sizes("---\nworkload: [orders, users]\n---")).toEqual([]);
  expect(sizes("---\nworkload: [5, 6]\n---")).toEqual([]);
  expect(sizes("---\ntitle: Shop\n---")).toEqual([]);
  expect(sizes("---\nworkload: {orders: 5\n---")).toEqual([]);
  expect([...workloadOf("# No front matter\n\nworkload:\n  orders: 5\n")]).toEqual([]);
});

test("a table's size raises a finding only above 100,000 rows, and one table's size says nothing of another's", () => {
  const sql = "CREATE TABLE users (id bigint PRIMARY KEY);\nCREATE TABLE orders (id bigint PRIMARY KEY, user_id bigint REFERENCES users (id));";
  const severities = (workload: Readonly<Record<string, number>>): string[] => found("foreign-key-no-index", sql, {}, "sql", workload).map(({ severity, title }) => `${severity}: ${title}`);
  const plain = "info: orders.user_id references users and has no index";
  expect(severities({})).toEqual([plain]);
  expect(severities({ orders: 100000 })).toEqual([plain]);
  expect(severities({ users: 9000000 })).toEqual([plain]);
  expect(severities({ orders: 100001 })).toEqual(["warning: orders.user_id references users and has no index, and this note expects 100,001 rows in orders"]);
  // The table is found however the front matter cases or qualifies its name.
  expect(severities({ "public.ORDERS": 3000000 })).toEqual(["warning: orders.user_id references users and has no index, and this note expects 3,000,000 rows in orders"]);
});

test("a note is reviewed in the dialect its front matter names", () => {
  const body = fence("CREATE TABLE a (id int PRIMARY KEY);\nCREATE TABLE b (id int PRIMARY KEY, a_id int REFERENCES a (id));");
  expect(reviewNote(body, defaultDialect, {}).map(({ rule }) => rule)).toEqual(["foreign-key-no-index"]);
  expect(reviewNote("---\nsql: sqlite\n---\n" + body, defaultDialect, {})).toEqual([]);
});

test("each rule has an example it speaks about, the one its first fixture and its page show", () => {
  expect(Object.keys(reviewExamples).sort()).toEqual(reviewRules.map(({ id }) => id).sort());
  for (const { id } of reviewRules) {
    const fixture = reviewFixtures.find(({ name }) => name === id);
    const example = reviewExamples[id];
    if (!fixture) throw new Error(`${id} has no fixture`);
    expect(example.lang, id).toBe(fixture.lang ?? "sql");
    // A plan's example is its fixture's plan cut to the fields the rule reads, and the rule says the same of both.
    if (example.lang === "sql") expect(example.text, id).toBe(fixture.firing);
    else expect(example.text.length, id).toBeLessThan(fixture.firing.length / 3);
    expect(found(id, example.text, fixture.naming, example.lang).map(({ title }) => title), id).toEqual(fixture.found.map(({ title }) => title));
  }
});

test("the list's rows stand by group in a set order and by place within a group, each with its mark, its evidence and its line", () => {
  const note =
    "# Shop\n\n" +
    fence("CREATE TABLE users (id bigint PRIMARY KEY, email text UNIQUE);\nCREATE TABLE logs (user_id bigint REFERENCES users (id));\nSELECT * FROM users LIMIT 5;\nSELECT 1 FROM payments WHERE order_id = 1;") +
    "\n" +
    fence('[{ "Plan": { "Node Type": "Sort", "Sort Space Type": "Disk", "Sort Space Used": 9000 } }]', "json");
  expect(reviewRows(note, reviewNote(note, defaultDialect, {})).map(({ group, lead, text, detail }) => [group, `${lead}  ${text}`, detail])).toEqual([
    ["Keys", "i Note  users.email is unique and can be null", "Structural · line 4"],
    ["Keys", "! Warning  logs has no primary key", "Structural · line 5"],
    ["Indexes", "i Note  logs.user_id references users and has no index", "Inferred · line 5"],
    ["Queries", "i Note  SELECT * takes every column of users, and any added later", "Inferred · line 6"],
    ["Queries", "i Note  LIMIT with no ORDER BY takes whichever rows come first", "Inferred · line 6"],
    ["Queries", "i Note  Cannot determine from the note whether an index serves payments.order_id, since the note does not define payments", "Needs context · line 7"],
    ["Plans", "! Warning  Sort did not fit in memory and wrote 9,000 kB to disk", "Observed · line 11"],
  ]);
  expect(reviewRows("", [])).toEqual([]);
  // An error is marked as M20's diagnostics mark one, though no rule gives one yet.
  const [first] = reviewNote(note, defaultDialect, {});
  if (!first) throw new Error("the note has findings");
  expect(reviewRows(note, [{ ...first, severity: "error" }]).map(({ lead, text }) => [lead, text])).toEqual([["\u00d7 Error", "users.email is unique and can be null"]]);
});

const apply = (note: string, edits: readonly { from: number; to: number; insert: string }[]): string => [...edits].sort((a, b) => b.from - a.from).reduce((text, { from, to, insert }) => text.slice(0, from) + insert + text.slice(to), note);

test("a comment above a statement dismisses that rule's finding there, and nothing else", () => {
  const sql = (above: string): string => fence(`CREATE TABLE users (id bigint PRIMARY KEY);\n${above}CREATE TABLE logs (\n  user_id bigint REFERENCES users (id),\n  email text UNIQUE\n);\nCREATE TABLE more (n int);`);
  const rules = (above: string): string[] => reviewNote(sql(above), defaultDialect, {}).map(({ rule, title }) => `${rule}: ${title}`);
  const all = ["no-primary-key: logs has no primary key", "foreign-key-no-index: logs.user_id references users and has no index", "unique-nullable: logs.email is unique and can be null", "no-primary-key: more has no primary key"];
  expect(rules("")).toEqual(all);
  // The one rule, on the one statement. The same rule on another statement stays.
  expect(rules("-- margin-review: ignore no-primary-key rows are only ever added\n")).toEqual(all.slice(1));
  // Each rule has a line of its own, and they stack. A reason is whatever follows the rule.
  expect(rules("-- margin-review: ignore no-primary-key append only\n  --   margin-review:  ignore   unique-nullable\n")).toEqual([all[1], all[3]]);
  // A comment about another rule, one that is not directly above, and words that only look alike dismiss nothing.
  expect(rules("-- margin-review: ignore select-star\n")).toEqual(all);
  expect(rules("-- margin-review: ignore no-primary-key\n\n")).toEqual(all);
  expect(rules("-- margin-review ignore no-primary-key\n")).toEqual(all);
  expect(rules("-- todo: margin-review: ignore no-primary-key\n")).toEqual(all);
  expect(rules("-- margin-review: ignore no-primary-key-at-all\n")).toEqual(all);
  // A comment at the end of the statement before is that statement's, and not a line of its own.
  expect(rules("CREATE TABLE other (id bigint PRIMARY KEY); -- margin-review: ignore no-primary-key\n")).toEqual(all);
  // What was dismissed is counted, so the list can say that something is not shown.
  expect(reviewedNote(sql("-- margin-review: ignore no-primary-key append only\n-- margin-review: ignore unique-nullable\n"), defaultDialect, {}).dismissed).toBe(2);
  expect(reviewedNote(sql(""), defaultDialect, {}).dismissed).toBe(0);
});

test("dismissing writes the rule and the reason on a line of its own above the finding's statement, at the statement's indent", () => {
  const note = "# Log\n\n" + fence("CREATE TABLE users (id bigint PRIMARY KEY);\n  CREATE TABLE logs (\n    user_id bigint REFERENCES users (id)\n  );\nDELETE FROM logs;");
  const { findings, model } = reviewedNote(note, defaultDialect, {});
  const find = (rule: ReviewRuleId) => {
    const finding = findings.find((each) => each.rule === rule);
    if (!finding) throw new Error(`no ${rule}`);
    return finding;
  };
  // The finding is inside the statement, three lines down, and the comment goes above the statement's first line.
  const edit = dismissEdit(note, model, find("foreign-key-no-index"), "  small table,\nnever joined ");
  if (!edit) throw new Error("the finding is in a statement");
  expect(apply(note, [edit])).toBe(note.replace("  CREATE TABLE logs (", "  -- margin-review: ignore foreign-key-no-index [logs.user_id references users and has no index] small table, never joined\n  CREATE TABLE logs ("));
  expect(reviewNote(apply(note, [edit]), defaultDialect, {}).map(({ rule }) => rule)).toEqual(["no-primary-key", "write-no-where"]);
  const query = dismissEdit(note, model, find("write-no-where"), "the nightly clear");
  if (!query) throw new Error("the finding is in a statement");
  expect(apply(note, [query])).toBe(note.replace("DELETE FROM logs;", "-- margin-review: ignore write-no-where [This DELETE has no WHERE, so it removes every row of logs] the nightly clear\nDELETE FROM logs;"));
  // A finding in a plan is in no statement, and a SQL comment has no place in json.
  const plan = fence(estimatePlan, "json");
  const [observed] = reviewedNote(plan, defaultDialect, {}).findings;
  if (!observed) throw new Error("the plan has findings");
  expect(dismissEdit(plan, reviewedNote(plan, defaultDialect, {}).model, observed, "a test table")).toBeUndefined();
});

test("a fix is shown as the lines it touches, before and after", () => {
  const note = fence("CREATE TABLE users (\n  id bigint,\n  CONSTRAINT users_pkey PRIMARY KEY (id)\n);\nCREATE TABLE logs (\n  user_id bigint REFERENCES users (id)\n);\nSELECT id FROM users WHERE id = NULL;");
  const fixOf = (rule: ReviewRuleId) => reviewNote(note, defaultDialect, { pk: "pk_{table}" }).find((each) => each.rule === rule)?.fix ?? [];
  // A name replaced: the one line it is on.
  expect(fixPreview(note, fixOf("naming-mismatch"))).toEqual({ before: "  CONSTRAINT users_pkey PRIMARY KEY (id)", after: "  CONSTRAINT pk_users PRIMARY KEY (id)" });
  expect(fixPreview(note, fixOf("equals-null"))).toEqual({ before: "SELECT id FROM users WHERE id = NULL;", after: "SELECT id FROM users WHERE id IS NULL;" });
  // A line added after a statement: the statement's last line, and then that line with the new one under it.
  expect(fixPreview(note, fixOf("foreign-key-no-index"))).toEqual({ before: ");", after: ");\nCREATE INDEX idx_logs_user_id ON logs (user_id);" });
  expect(fixPreview(note, [])).toEqual({ before: "", after: "" });
});

const planned = (plan: unknown): string[][] => {
  const note = "# Slow query\n\n" + fence(JSON.stringify(plan, null, 2), "json");
  return reviewSchema({ note, model: parseSchema(note, defaultDialect), naming: {} }).map(({ rule, title, span }) => [rule, title, note.slice(span.from, span.to)]);
};
const node = (type: string, more: Record<string, unknown> = {}, children: unknown[] = []): Record<string, unknown> => ({ "Node Type": type, ...more, ...(children.length > 0 ? { Plans: children } : {}) });

test("a plan is known by its shape, and any other json in the note is left alone", () => {
  expect(planned({ name: "margin", version: 1 })).toEqual([]);
  expect(planned([{ Plan: "none" }])).toEqual([]);
  expect(planned([{ Plan: { "Total Cost": 1 } }])).toEqual([]);
  expect(planned([{ Plan: { "Sort Space Type": "Disk" } }])).toEqual([]);
  const scan = node("Seq Scan", { "Relation Name": "t", Filter: "(a = 1)" });
  // psql prints a list of one. A plan copied without its brackets is still a plan.
  expect(planned([{ Plan: scan }])).toEqual([["plan-seq-scan-filter", "Seq Scan on t reads every row and keeps those where (a = 1)", '"Node Type": "Seq Scan"']]);
  expect(planned({ Plan: scan })).toEqual([["plan-seq-scan-filter", "Seq Scan on t reads every row and keeps those where (a = 1)", '"Node Type": "Seq Scan"']]);
  // Json that does not parse, and a plan in a block that is not json, are no plan.
  const broken = fence('[{ "Plan": { "Node Type": "Seq Scan", "Filter": "(a = 1)" }', "json");
  expect(reviewSchema({ note: broken, model: parseSchema(broken, defaultDialect), naming: {} })).toEqual([]);
  const text = fence(plainPlan, "text");
  expect(reviewSchema({ note: text, model: parseSchema(text, defaultDialect), naming: {} })).toEqual([]);
});

test("each node of a plan is judged, and its finding sits on that node's own type", () => {
  const plan = [
    {
      Plan: node("Nested Loop", { "Plan Rows": 5, "Actual Rows": 5, "Actual Loops": 1 }, [
        node("Seq Scan", { "Relation Name": "a", "Plan Rows": 1000, "Actual Rows": 12, "Actual Loops": 1 }),
        node("Sort", { "Sort Space Type": "Disk", "Plan Rows": 1, "Actual Rows": 1, "Actual Loops": 12 }, [node("Seq Scan", { "Relation Name": "b", Filter: "(x > 0)", "Plan Rows": 9, "Actual Rows": 1, "Rows Removed by Filter": 0, "Actual Loops": 12 })]),
        node("Index Scan", { "Relation Name": "c", Filter: "(y > 0)", "Plan Rows": 1, "Actual Rows": 0, "Actual Loops": 0 }),
      ]),
    },
  ];
  const note = fence(JSON.stringify(plan, null, 2), "json");
  const nodes = planNodes(note);
  expect(nodes.map(({ span }) => note.slice(span.from, span.to))).toEqual(['"Node Type": "Nested Loop"', '"Node Type": "Seq Scan"', '"Node Type": "Sort"', '"Node Type": "Seq Scan"', '"Node Type": "Index Scan"']);
  // The two scans are told apart by where they stand, though their types read the same.
  expect(nodes[1]?.span.from).toBeLessThan(nodes[3]?.span.from ?? 0);
  expect(planned(plan).map(([rule, title]) => [rule, title])).toEqual([
    ["plan-row-estimate", "Seq Scan on a was planned for 1,000 rows and gave 12"],
    ["plan-sort-disk", "Sort did not fit in memory and wrote its rows to disk"],
    ["plan-seq-scan-filter", "Seq Scan on b read 1 row to keep 1"],
  ]);
});

test("planned and real rows are far apart at ten times, either way, and a node the run never reached has nothing to compare", () => {
  const rowsOf = (plannedRows: number, real: number, loops = 1): string[] => planned([{ Plan: node("Hash Join", { "Plan Rows": plannedRows, "Actual Rows": real, "Actual Loops": loops }) }]).map(([, title]) => title ?? "");
  expect(rowsOf(100, 999)).toEqual([]);
  expect(rowsOf(100, 1000)).toEqual(["Hash Join was planned for 100 rows and gave 1,000"]);
  expect(rowsOf(1000, 100)).toEqual(["Hash Join was planned for 1,000 rows and gave 100"]);
  expect(rowsOf(1, 0.33, 3)).toEqual([]);
  // No row where some were planned is far apart once ten were planned, and PostgreSQL plans one row at the least.
  expect(rowsOf(9, 0)).toEqual([]);
  expect(rowsOf(10, 0)).toEqual(["Hash Join was planned for 10 rows and gave 0"]);
  expect(rowsOf(1, 250, 4)).toEqual(["Hash Join was planned for 1 row and gave 250, in each of 4 loops"]);
  expect(rowsOf(1, 5000, 0)).toEqual([]);
});

test("a plan with no ANALYZE says what was planned and nothing about what happened", () => {
  const note = fence(plainPlan, "json");
  expect(reviewSchema({ note, model: parseSchema(note, defaultDialect), naming: {} }).map(({ rule }) => rule)).toEqual(["plan-seq-scan-filter"]);
  const real = fence(estimatePlan, "json");
  expect(reviewSchema({ note: real, model: parseSchema(real, defaultDialect), naming: {} }).map(({ rule }) => rule)).toEqual(["plan-row-estimate", "plan-seq-scan-filter"]);
});

test("a type written inside a string is no node, and when types and nodes do not pair up a finding sits on the block's first line", () => {
  const quoted = fence('[{ "Plan": { "Filter": "(a = 1)", "Node Type": "Seq Scan", "Note": "\\"Node Type\\": \\"x\\" is quoted here" } }]', "json");
  expect(reviewSchema({ note: quoted, model: parseSchema(quoted, defaultDialect), naming: {} }).map(({ span }) => quoted.slice(span.from, span.to))).toEqual(['"Node Type": "Seq Scan"']);
  // A child with no type of its own is a node the text has no place for, so no node can be placed by counting.
  const odd = fence('[\n{ "Plan": { "Node Type": "Seq Scan", "Filter": "(a = 1)", "Plans": [{ "Relation Name": "x" }] } }\n]', "json");
  expect(reviewSchema({ note: odd, model: parseSchema(odd, defaultDialect), naming: {} }).map(({ span }) => odd.slice(span.from, span.to))).toEqual(["["]);
});

// `make review-live` runs this file with MARGIN_WRITE_REVIEW_LIVE set to a folder, and then runs
// each check query in a real PostgreSQL that holds the firing schema and one that holds the quiet
// one. Without it nothing is written.
test("the fixtures and their check queries can be written out for the real database", () => {
  const dir = process.env.MARGIN_WRITE_REVIEW_LIVE;
  if (dir === undefined || dir === "") return;
  mkdirSync(dir, { recursive: true });
  // A rule over queries has no check query, so its fixtures have nothing for the database to run.
  for (const { name, firing, quiet, found: expected } of reviewFixtures.filter((fixture) => fixture.found.every(({ check }) => check !== undefined))) {
    writeFileSync(join(dir, `${name}.firing.sql`), `${firing}\n`);
    writeFileSync(join(dir, `${name}.quiet.sql`), `${quiet}\n`);
    expected.forEach(({ check }, at) => writeFileSync(join(dir, `${name}.${at + 1}.check.sql`), `${check ?? ""}\n`));
  }
});

// `make review-live` runs this file once more with MARGIN_READ_LIVE_PLANS set to the folder its
// PostgreSQL wrote five plans into, the same five the kept fixtures were. A field a later
// PostgreSQL renames shows here. Without it nothing is read.
test("the plans a live PostgreSQL gives are read as the kept ones are", () => {
  const dir = process.env.MARGIN_READ_LIVE_PLANS;
  if (dir === undefined || dir === "") return;
  const rulesFor = (name: string): string[] => {
    const note = fence(readFileSync(join(dir, `${name}.json`), "utf8").trimEnd(), "json");
    return reviewSchema({ note, model: parseSchema(note, defaultDialect), naming: {} }).map(({ rule }) => rule);
  };
  expect(rulesFor("estimate")).toEqual(["plan-row-estimate", "plan-seq-scan-filter"]);
  expect(rulesFor("sort")).toEqual(["plan-sort-disk"]);
  expect(rulesFor("sort-memory")).toEqual([]);
  expect(rulesFor("plain")).toEqual(["plan-seq-scan-filter"]);
  expect(rulesFor("index")).toEqual([]);
});
