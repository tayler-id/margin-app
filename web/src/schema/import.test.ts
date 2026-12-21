import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { importedBlock } from "./import";
import { parseDialect, sqliteDialect, type Dialect } from "./dialects";
import { parseSchema } from "./parse";
import { checkSchema } from "./rules";

const fixture = (name: string) => readFileSync(new URL(`./import-fixtures/${name}`, import.meta.url), "utf8");
const postgres = (): Dialect => {
  const found = parseDialect("postgresql 17");
  if (!found) throw new Error("no PostgreSQL 17 dialect");
  return found;
};

/** What Import Schema puts in a note, read back the way the editor reads it. */
const readBack = (ddl: string, dialect: Dialect) => parseSchema(importedBlock(ddl), dialect);

describe("an imported schema", () => {
  it("sits in one sql block", () => {
    expect(importedBlock("CREATE TABLE t (a int);\n")).toBe("```sql\nCREATE TABLE t (a int);\n```");
    expect(importedBlock("CREATE TABLE t (a int);")).toBe("```sql\nCREATE TABLE t (a int);\n```");
  });

  it("from SQLite reads back with no statement Margin cannot read", () => {
    const model = readBack(fixture("sqlite-import.sql"), sqliteDialect);
    expect(model.statements.map((statement) => statement.kind)).toEqual(["table", "table", "index", "index"]);
    expect([...model.tables.keys()]).toEqual(["authors", "books"]);
  });

  it("from SQLite draws no finding under the SQLite dialect", () => {
    expect(checkSchema(readBack(fixture("sqlite-import.sql"), sqliteDialect))).toEqual([]);
  });

  it("from SQLite under PostgreSQL's dialect flags SQLite's own types, so the dialect matters", () => {
    const titles = checkSchema(readBack(fixture("sqlite-import.sql"), postgres())).map(({ title }) => title);
    expect(titles).toEqual(["PostgreSQL 17 has no type BLOB"]);
  });

  it("from PostgreSQL reads back with no statement Margin cannot read and no finding", () => {
    const model = readBack(fixture("postgres-import.sql"), postgres());
    expect(model.statements.filter(({ kind }) => kind !== "table" && kind !== "index" && kind !== "enum")).toEqual([]);
    expect(checkSchema(model)).toEqual([]);
  });
});

describe("an imported MySQL schema", () => {
  // AppDatabaseTests/MySQLDriverTests.swift writes this fixture from a real server (M27.9).
  it("reads as statements the check leaves alone, so it draws no finding under any dialect", () => {
    const ddl = fixture("mysql-import.sql");
    for (const dialect of [sqliteDialect, postgres()]) {
      const model = readBack(ddl, dialect);
      expect(model.statements.map(({ kind }) => kind)).toEqual(["unknown", "unknown"]);
      expect(checkSchema(model)).toEqual([]);
    }
  });
});
