import { describe, expect, test } from "vitest";
import { asksFirst, classify, strongest } from "./classify";

const first = (sql: string) => {
  const [one] = classify(sql);
  if (!one) throw new Error(`nothing in ${sql}`);
  return one;
};
const cls = (sql: string) => first(sql).cls;

describe("classify", () => {
  test.each(["SELECT * FROM users", "select 1", "SHOW server_version", "VALUES (1), (2)", "TABLE users", "WITH r AS (SELECT 1) SELECT * FROM r", "EXPLAIN SELECT 1", "EXPLAIN DELETE FROM users", "EXPLAIN VERBOSE UPDATE users SET a = 1", "EXPLAIN (ANALYZE false) DELETE FROM users", "EXPLAIN (ANALYZE off, COSTS on) DELETE FROM users", "COPY users TO STDOUT", "COPY (SELECT 1) TO STDOUT"])("%s reads", (sql) => {
    expect(cls(sql)).toBe("read");
  });

  test.each(["INSERT INTO users VALUES (1)", "UPDATE users SET a = 1", "DELETE FROM users", "MERGE INTO a USING b ON a.id = b.id WHEN MATCHED THEN DELETE", "COPY users FROM STDIN", "COPY users TO '/tmp/x'", "COPY (SELECT 1) TO '/tmp/x'", "SET search_path = app", "SET default_transaction_read_only = off", "SET SESSION CHARACTERISTICS AS TRANSACTION READ WRITE", "RESET ALL"])("%s writes", (sql) => {
    expect(cls(sql)).toBe("write");
  });

  test.each(["CREATE TABLE t (a int)", "ALTER TABLE t ADD COLUMN a int", "DROP TABLE t", "TRUNCATE t", "GRANT SELECT ON t TO app", "REVOKE ALL ON t FROM app", "COMMENT ON TABLE t IS 'x'", "VACUUM t", "REINDEX TABLE t", "ANALYZE t", "REFRESH MATERIALIZED VIEW v"])("%s changes the schema", (sql) => {
    expect(cls(sql)).toBe("schema");
  });

  test.each(["BEGIN", "COMMIT", "DO $$ BEGIN END $$", "CALL thing()", "LOCK TABLE t", "PRAGMA journal_mode = wal", "FROBNICATE t"])("%s is unknown", (sql) => {
    expect(cls(sql)).toBe("unknown");
  });

  test("WITH hiding a DELETE writes", () => {
    expect(first("WITH gone AS (DELETE FROM notes WHERE id = 1 RETURNING *) SELECT * FROM gone")).toEqual({ cls: "write", operation: "DELETE", tables: ["notes"] });
  });

  test("WITH ending in an INSERT writes", () => {
    expect(first("WITH r AS (SELECT 1) INSERT INTO notes SELECT * FROM r")).toEqual({ cls: "write", operation: "INSERT", tables: ["notes"] });
  });

  test("SELECT INTO makes a table", () => {
    expect(first("SELECT * INTO backup FROM notes")).toEqual({ cls: "write", operation: "SELECT INTO", tables: ["backup"] });
  });

  test("a word that merely holds INTO is no INTO", () => {
    expect(cls("SELECT intonation FROM notes")).toBe("read");
  });

  test("EXPLAIN ANALYZE runs the statement, so it counts as it", () => {
    expect(first("EXPLAIN ANALYZE DELETE FROM notes")).toEqual({ cls: "write", operation: "EXPLAIN ANALYZE DELETE", tables: ["notes"] });
    expect(first("EXPLAIN (ANALYZE) DELETE FROM notes").cls).toBe("write");
    expect(first("EXPLAIN (ANALYZE true, BUFFERS) UPDATE notes SET a = 1").tables).toEqual(["notes"]);
    expect(first("EXPLAIN ANALYZE VERBOSE DELETE FROM notes").cls).toBe("write");
    expect(first("EXPLAIN VERBOSE ANALYZE DELETE FROM notes").cls).toBe("write");
    expect(first("EXPLAIN ANALYZE SELECT 1").cls).toBe("read");
  });

  test("SELECT FOR UPDATE takes locks, so it asks", () => {
    expect(cls("SELECT * FROM notes FOR UPDATE")).toBe("write");
  });

  test("a comment hides nothing and fools nothing", () => {
    expect(cls("-- SELECT 1\nDELETE FROM notes")).toBe("write");
    expect(cls("/* DELETE */ SELECT 1")).toBe("read");
    expect(cls("DELETE /* SELECT */ FROM notes")).toBe("write");
  });

  test("a string hides nothing and fools nothing", () => {
    expect(cls("SELECT 'DELETE FROM notes'")).toBe("read");
    expect(classify("SELECT 'a;b'").length).toBe(1);
    expect(classify("SELECT 'a'; DELETE FROM notes").map(({ cls: one }) => one)).toEqual(["read", "write"]);
  });

  test("a quoted name that looks like a verb is a name", () => {
    expect(cls('SELECT "delete" FROM "update"')).toBe("read");
  });

  test("an unclosed string stays unknown", () => {
    expect(cls("SELECT 'never closes")).toBe("unknown");
  });

  test("each statement of a block comes back, in order", () => {
    expect(classify("SELECT 1;\n-- then\nDELETE FROM a;\nDROP TABLE b;").map(({ operation }) => operation)).toEqual(["SELECT", "DELETE", "DROP TABLE"]);
  });

  test("blank text and lone semicolons are no statements", () => {
    expect(classify("")).toEqual([]);
    expect(classify(" ;; -- nothing\n")).toEqual([]);
  });

  test("targets come as written, with their schema", () => {
    expect(first('UPDATE ONLY "App".notes SET a = 1').tables).toEqual(["App.notes"]);
    expect(first("DELETE FROM ONLY a.b").tables).toEqual(["a.b"]);
    expect(first("DROP TABLE IF EXISTS a.b").tables).toEqual(["a.b"]);
    expect(first("CREATE TABLE IF NOT EXISTS a.b (c int)").tables).toEqual(["a.b"]);
    expect(first("ALTER TABLE ONLY a.b ADD c int").tables).toEqual(["a.b"]);
    expect(first("TRUNCATE a.b").tables).toEqual(["a.b"]);
    expect(first("COPY a.b FROM STDIN").tables).toEqual(["a.b"]);
  });
});

describe("a script", () => {
  test("takes its strongest class", () => {
    expect(strongest(classify("SELECT 1"))).toBe("read");
    expect(strongest(classify("SELECT 1; DELETE FROM a"))).toBe("write");
    expect(strongest(classify("DELETE FROM a; DROP TABLE b; SELECT 1"))).toBe("schema");
  });

  test("an unknown statement counts as a write", () => {
    expect(strongest(classify("SELECT 1; FROBNICATE"))).not.toBe("read");
    expect(asksFirst(classify("FROBNICATE"))).toBe(true);
  });

  test("only reads ask nothing", () => {
    expect(asksFirst(classify("SELECT 1; SHOW x"))).toBe(false);
    expect(asksFirst(classify("SELECT 1; SET x = 1"))).toBe(true);
    expect(asksFirst([])).toBe(false);
  });
});
