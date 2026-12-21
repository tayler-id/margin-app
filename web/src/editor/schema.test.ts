import { describe, expect, test } from "vitest";
import { defaultDialect, parseDialect } from "../schema/dialects";
import { schemaMarks } from "./schema";

const sql = (body: string): string => `\`\`\`sql\n${body}\n\`\`\`\n`;
const read = (note: string, dialect = defaultDialect) => schemaMarks(note, dialect).map(({ from, to, severity, title }) => [note.slice(from, to), severity, title]);

describe("schemaMarks", () => {
  test("a finding lands on its text, in note offsets", () => {
    const note = `Words before.\n\n${sql("CREATE TABLE a (id int, PRIMARY KEY (idd));")}`;
    expect(read(note)).toEqual([["idd", "error", "a has no column idd"]]);
  });

  test("a clean schema marks nothing", () => {
    expect(read(sql("CREATE TABLE a (id int PRIMARY KEY);"))).toEqual([]);
  });

  test("a note with no sql block marks nothing, whatever its text says", () => {
    expect(read("CREATE TABLE a (b strng);\n")).toEqual([]);
  });

  test("a block of queries is no schema, so it marks nothing", () => {
    expect(read(sql("SELECT * FROM users;\nGRANT SELECT ON users TO app;"))).toEqual([]);
  });

  test("a block that only alters a table is schema", () => {
    expect(read(sql("ALTER TABLE t ADD COLUMN a strng;")).map(([text]) => text)).toEqual(["t", "strng"]);
  });

  test("a block that only drops things is no schema", () => {
    expect(read(sql("DROP TABLE t;"))).toEqual([]);
  });

  test("a statement Margin keeps as written gets a note on its first line", () => {
    const note = sql("CREATE TABLE a (id int);\nGRANT SELECT\n  ON a TO app;");
    expect(read(note)).toEqual([["GRANT SELECT", "info", "Not checked"]]);
    expect(schemaMarks(note, defaultDialect)[0]?.explanation).toBe("Margin does not read this statement yet.");
  });

  test("the note's own dialect wins over the default", () => {
    const body = sql("CREATE TABLE t (a int, UNIQUE NULLS NOT DISTINCT (a));");
    const old = parseDialect("postgresql 14") ?? defaultDialect;
    expect(read(body, old).map(([, severity]) => severity)).toEqual(["error"]);
    expect(read(`---\nsql: postgresql 16\n---\n${body}`, old)).toEqual([]);
  });

  test("a dialect Margin does not know says so at the first statement", () => {
    expect(read(`---\nsql: oracle 19\n---\n${sql("CREATE TABLE t (a int);")}`)).toEqual([["CREATE TABLE t (a int);", "info", 'Margin does not know the SQL dialect "oracle 19", so it checks this note as PostgreSQL 17.']]);
  });

  test("marks come in note order", () => {
    expect(read(sql("GRANT x;\nCREATE TABLE a (b strng);")).map(([text]) => text)).toEqual(["GRANT x;", "strng"]);
  });

  test("an explanation goes with each finding", () => {
    expect(schemaMarks(sql("CREATE TABLE a (b_id int REFERENCES b (id));"), defaultDialect)[0]?.explanation).toBe("This note has no table named b, so Margin cannot check this reference.");
  });
});

// M20-P3-4: a pg_dump has hundreds of statements Margin keeps as written, and each was marked.
test("statements kept as written are marked once for each kind and reason, with how many there are", () => {
  const note = sql("CREATE TABLE t (id int);\nCREATE SEQUENCE t_id_seq;\nCREATE SEQUENCE u_id_seq;\nCREATE SEQUENCE v_id_seq;");
  const notes = schemaMarks(note, defaultDialect).filter(({ title }) => title === "Not checked");
  expect(notes.map(({ from, to, explanation }) => [note.slice(from, to), explanation])).toEqual([["CREATE SEQUENCE t_id_seq;", "Margin does not read this statement yet. The note holds 3 like it, marked here once."]]);
});

// M20-P3-4: a quoted name with a space in a statement kept as written is that whole name.
test("a reference to a view with a space in its quoted name is no finding", () => {
  const note = sql('CREATE MATERIALIZED VIEW "big orders" AS SELECT 1 AS x;\nCREATE TABLE t (id int);\nCREATE INDEX big_x ON "big orders" (x);');
  expect(read(note).filter(([, , title]) => String(title).startsWith("No table"))).toEqual([]);
});
