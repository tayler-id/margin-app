import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { defaultDialect, parseDialect, sqliteDialect } from "../dialects";
import { parseSchema } from "../parse";
import { reviewFixtures, type Expected } from "./fixtures";
import { reviewRules, reviewSchema } from "./index";
import type { ReviewRuleId } from "./rule";

const fence = (sql: string): string => "```sql\n" + sql + "\n```\n";

/** A rule's findings over a schema, each as where it is, what it says, its check, and the SQL once its fix is made. */
function found(rule: ReviewRuleId, sql: string, naming = {}): Expected[] {
  const note = fence(sql);
  return reviewSchema({ note, model: parseSchema(note, defaultDialect), naming })
    .filter((each) => each.rule === rule)
    .map(({ span, severity, title, check, fix }) => {
      const fixed = fix && [...fix].sort((a, b) => b.from - a.from).reduce((text, { from, to, insert }) => text.slice(0, from) + insert + text.slice(to), note);
      return { at: note.slice(span.from, span.to), severity, title, check: check ?? "no query", ...(fixed === undefined ? {} : { fixed: fixed.slice(7, -5) }) };
    });
}

for (const fixture of reviewFixtures) {
  test(`${fixture.name} fires on its schema and says what it found`, () => {
    expect(found(fixture.rule, fixture.firing, fixture.naming)).toEqual(fixture.found);
  });
  test(`${fixture.name} stays quiet on a schema without the problem`, () => {
    expect(found(fixture.rule, fixture.quiet, fixture.naming)).toEqual([]);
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

// `make review-live` runs this file with MARGIN_WRITE_REVIEW_LIVE set to a folder, and then runs
// each check query in a real PostgreSQL that holds the firing schema and one that holds the quiet
// one. Without it nothing is written.
test("the fixtures and their check queries can be written out for the real database", () => {
  const dir = process.env.MARGIN_WRITE_REVIEW_LIVE;
  if (dir === undefined || dir === "") return;
  mkdirSync(dir, { recursive: true });
  for (const { name, firing, quiet, found: expected } of reviewFixtures) {
    writeFileSync(join(dir, `${name}.firing.sql`), `${firing}\n`);
    writeFileSync(join(dir, `${name}.quiet.sql`), `${quiet}\n`);
    expected.forEach(({ check }, at) => writeFileSync(join(dir, `${name}.${at + 1}.check.sql`), `${check}\n`));
  }
});
