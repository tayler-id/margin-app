import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { copiedSchema, translateSchema, type Target } from "./translate";
import { translateFixtures } from "./translate-fixtures";

const fence = (sql: string): string => "```sql\n" + sql + "\n```\n";
const targets: readonly Target[] = ["sqlite", "mysql"];

for (const fixture of translateFixtures) {
  for (const target of targets) {
    test(`${fixture.name} for ${target}: ${fixture.about}`, () => {
      expect(translateSchema(fence(fixture.source), target)).toEqual(fixture[target]);
    });
  }
}

test("the fixtures name eleven schemas, each with a result for both targets", () => {
  expect(translateFixtures.map(({ name }) => name)).toEqual(["shop", "types", "counting", "defaults", "constraints", "indexes", "rest", "keyed", "names", "escapes", "pgonly"]);
  for (const { name, sqlite, mysql } of translateFixtures) {
    expect(sqlite.sql.length, name).toBeGreaterThan(0);
    expect(mysql.sql.length, name).toBeGreaterThan(0);
  }
});

test("a note with no table and no index has nothing to copy", () => {
  expect(translateSchema("Just words.\n", "sqlite")).toBeNull();
  expect(translateSchema(fence("SELECT 1;"), "mysql")).toBeNull();
  expect(translateSchema(fence("CREATE TABLE gone (id integer);\nDROP TABLE gone;"), "sqlite")).toBeNull();
});

test("a table is written once, from every block of the note, with a later block's ALTER TABLE in it", () => {
  const note = "# Shop\n\n" + fence("CREATE TABLE users (id integer PRIMARY KEY);") + "\nLater.\n\n" + fence("ALTER TABLE users ADD COLUMN email text;\nCREATE INDEX idx_users_email ON users (email);");
  expect(translateSchema(note, "sqlite")).toEqual({
    sql: 'CREATE TABLE "users" (\n  "id" INTEGER NOT NULL,\n  "email" TEXT,\n  PRIMARY KEY ("id")\n);\n\nCREATE INDEX "idx_users_email" ON "users" ("email");',
    losses: [],
  });
  // The loss's line is the note's own, counted from 1, here the ALTER TABLE's.
  expect(translateSchema(note, "mysql")?.losses).toEqual([{ what: "text in a key becomes VARCHAR(255), since MySQL needs a length there", lines: [10] }]);
});

test("what is copied leads with the losses as comments, each with its lines, or says nothing was lost", () => {
  const made = translateSchema(fence("CREATE TABLE t (a uuid, b uuid, c timestamptz);"), "mysql");
  if (!made) throw new Error("nothing was made");
  expect(copiedSchema(made, "mysql")).toBe(
    [
      "-- From PostgreSQL, for MySQL. 2 things changed or left out:",
      "--   uuid becomes CHAR(36) (line 2).",
      "--   timestamptz becomes DATETIME(6), which holds no time zone (line 2).",
      "",
      "CREATE TABLE `t` (",
      "  `a` CHAR(36),",
      "  `b` CHAR(36),",
      "  `c` DATETIME(6)",
      ");",
      "",
    ].join("\n"),
  );
  const clean = translateSchema(fence("CREATE TABLE t (a integer);\nCREATE TABLE u (a uuid);"), "sqlite");
  if (!clean) throw new Error("nothing was made");
  expect(copiedSchema({ ...clean, losses: [] }, "sqlite").split("\n")[0]).toBe("-- From PostgreSQL, for SQLite. Nothing was lost.");
  expect(copiedSchema({ sql: "x", losses: [{ what: "One thing", lines: [3, 9] }] }, "sqlite")).toBe("-- From PostgreSQL, for SQLite. 1 thing changed or left out:\n--   One thing (lines 3, 9).\n\nx\n");
});

test("a column's COLLATE is left out and said so, though M20's reader drops it from its model", () => {
  const note = fence('CREATE TABLE t (\n  a text COLLATE "C" NOT NULL,\n  b text\n);');
  for (const target of targets) {
    const made = translateSchema(note, target);
    expect(made?.losses, target).toEqual([{ what: "COLLATE is left out", lines: [3] }]);
    expect(made?.sql.includes("COLLATE"), target).toBe(false);
  }
});

test("text from the note that spans lines stays inside its comment, in the list of losses and in an index kept as a comment (M22.F1)", () => {
  const note = fence("create table t (a int, b int)\n partition by range (a,\n b);\ncreate unique index i on t (a)\n  where a > 0\n  and b > 1;\nalter table t add check (a::text\n <> 'x');");
  for (const target of targets) {
    const made = translateSchema(note, target);
    if (!made) throw new Error("the note has a table");
    const copied = copiedSchema(made, target);
    // Every line is SQL Margin wrote or a comment. None is the tail of a comment's text.
    expect(copied.split("\n").filter((line) => /^ b\)|^ <> 'x'|^\s+and b > 1/.test(line))).toEqual(target === "sqlite" ? ["  and b > 1;"] : []);
    expect(copied).toContain("--   partition by range (a, b) is left out (line 2).");
    expect(copied).toContain("--   CHECK (a::text <> 'x') is left out, since it holds a PostgreSQL cast (line 8).");
  }
  // SQLite has partial indexes, so there the index is SQL and keeps its lines. MySQL gets it as one comment line.
  expect(copiedSchema(translateSchema(note, "mysql") ?? { sql: "", losses: [] }, "mysql")).toContain("-- CREATE UNIQUE INDEX `i` ON `t` (`a`) WHERE a > 0 and b > 1;\n");
});

// `make sql-live` runs this file with MARGIN_WRITE_SQL_LIVE set to a folder, and then runs each
// file in it through the real database. Without it nothing is written.
test("the fixtures can be written out for the real databases to read", () => {
  const dir = process.env.MARGIN_WRITE_SQL_LIVE;
  if (dir === undefined || dir === "") return;
  mkdirSync(dir, { recursive: true });
  for (const { name, source, sqlite, mysql, checks } of translateFixtures) {
    writeFileSync(join(dir, `${name}.source.sql`), `${source}\n`);
    writeFileSync(join(dir, `${name}.sqlite.sql`), `${sqlite.sql}\n`);
    writeFileSync(join(dir, `${name}.mysql.sql`), `${mysql.sql}\n`);
    for (const [kind, check] of Object.entries(checks ?? {})) {
      writeFileSync(join(dir, `${name}.${kind}.check`), `${check.query}\n`);
      writeFileSync(join(dir, `${name}.${kind}.expect`), `${check.rows}\n`);
    }
  }
});

// M22-P2.4: a PostgreSQL pattern match or a || that MySQL reads as OR would run differently or not at all.
test("a CHECK, a generated column or an index's WHERE that holds a PostgreSQL-only form is left out and said so", () => {
  const source = "CREATE TABLE t (\n  n text CHECK (n ~ '^a'),\n  full_name text GENERATED ALWAYS AS (a || ' ' || b) STORED,\n  a text,\n  b text,\n  m int\n);\nCREATE INDEX t_m ON t (m) WHERE n ~ 'x';";
  const mysql = translateSchema(fence(source), "mysql");
  const running = (sql = "") => sql.split("\n").filter((line) => !line.startsWith("--")).join("\n");
  expect(running(mysql?.sql).includes("~")).toBe(false);
  expect(running(mysql?.sql).includes("||")).toBe(false);
  expect(mysql?.losses.map(({ what }) => what)).toEqual([
    "CHECK (n ~ '^a') is left out, since it holds PostgreSQL's ~ pattern match",
    "GENERATED ALWAYS AS (a || ' ' || b) STORED is left out, since it holds ||, which MySQL reads as OR",
    "An index with a WHERE is left out as a comment, since MySQL has no partial index",
  ]);
  const sqlite = translateSchema(fence(source), "sqlite");
  expect(sqlite?.sql).toContain("GENERATED ALWAYS AS (a || ' ' || b) STORED");
  expect(sqlite?.sql).toContain("-- CREATE INDEX");
  expect(sqlite?.losses.map(({ what }) => what)).toEqual([
    "CHECK (n ~ '^a') is left out, since it holds PostgreSQL's ~ pattern match",
    "An index with a WHERE is left out as a comment, since its WHERE holds PostgreSQL's ~ pattern match",
  ]);
});

// SQLite and MySQL read E'a\tb' as a name and then a string, so neither could run the CHECK.
test("a CHECK that holds an E'...' string is left out and said so, and an E inside a string is only a letter", () => {
  const source = "CREATE TABLE t (\n  a text CHECK (a <> E'x\\ty'),\n  b text CHECK (b IN ('A', 'E')),\n  c text CHECK (c <> 'it''s E''s')\n);";
  for (const target of targets) {
    const made = translateSchema(fence(source), target);
    expect(made?.losses, target).toEqual([{ what: "CHECK (a <> E'x\\ty') is left out, since it holds PostgreSQL's E'...' string", lines: [3] }]);
    expect(made?.sql.includes("E'x"), target).toBe(false);
    expect(made?.sql, target).toContain("CHECK (b IN ('A', 'E'))");
    expect(made?.sql, target).toContain("CHECK (c <> 'it''s E''s')");
  }
});

// M22-P3.6: an operator class is PostgreSQL's alone, and its name is not a keyword to upper-case.
test("an index column's operator class is left out and said so, and DESC keeps its place", () => {
  const out = translateSchema(fence("CREATE TABLE t (n text, m int);\nCREATE INDEX t_n ON t (n text_pattern_ops, m desc);"), "sqlite");
  expect(out?.sql).toContain('ON "t" ("n", "m" DESC);');
  expect(out?.losses.map(({ what }) => what)).toEqual(["The operator class text_pattern_ops is left out"]);
});
