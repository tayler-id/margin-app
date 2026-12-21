import { describe, expect, test } from "vitest";
import { sqlOf } from "../flavors/front-matter";
import { canonicalType, defaultDialect, dialectName, firstVersion, hasFeature, hasType, mysqlDialect, parseDialect, sqliteDialect, typeArrivesLater, type Dialect } from "./dialects";
import { translateFixtures } from "./translate-fixtures";

const version = (text: string): number | undefined => parseDialect(text)?.version;
const dialect = (text: string): Dialect => {
  const found = parseDialect(text);
  if (!found) throw new Error(`no dialect for ${text}`);
  return found;
};

describe("parseDialect", () => {
  test("reads a name and a version", () => {
    expect(parseDialect("postgresql 16")).toMatchObject({ id: "postgresql", version: 16, maxIdentifier: 63 });
  });

  test("ignores case and takes postgres for postgresql", () => {
    expect(version("PostgreSQL 13")).toBe(13);
    expect(version("postgres 15")).toBe(15);
    expect(version("  postgresql   14 ")).toBe(14);
  });

  test("a name alone means the newest version", () => {
    expect(version("postgresql")).toBe(17);
  });

  test("refuses versions and names Margin does not hold", () => {
    expect(parseDialect("postgresql 12")).toBeUndefined();
    expect(parseDialect("postgresql 18")).toBeUndefined();
    expect(parseDialect("postgresql 16.2")).toBeUndefined();
    expect(parseDialect("oracle 19")).toBeUndefined();
    expect(parseDialect("")).toBeUndefined();
  });

  test("names itself as a person would write it", () => {
    expect(dialectName(dialect("postgresql 16"))).toBe("PostgreSQL 16");
  });
});

describe("features", () => {
  test("NULLS NOT DISTINCT starts at PostgreSQL 15", () => {
    expect(hasFeature(dialect("postgresql 14"), "nullsNotDistinct")).toBe(false);
    expect(hasFeature(dialect("postgresql 15"), "nullsNotDistinct")).toBe(true);
    expect(firstVersion(dialect("postgresql 13"), "nullsNotDistinct")).toBe(15);
  });

  test("column compression and multiranges start at PostgreSQL 14", () => {
    expect(hasFeature(dialect("postgresql 13"), "columnCompression")).toBe(false);
    expect(hasFeature(dialect("postgresql 14"), "columnCompression")).toBe(true);
    expect(hasFeature(dialect("postgresql 13"), "multirange")).toBe(false);
    expect(hasFeature(dialect("postgresql 17"), "multirange")).toBe(true);
  });
});

describe("types", () => {
  const newest = defaultDialect;

  test("knows the built-in types and their aliases, in any case", () => {
    for (const name of ["bigint", "int8", "INTEGER", "int", "text", "character varying", "varchar", "double precision", "timestamptz", "timestamp with time zone", "time without time zone", "jsonb", "uuid", "numeric", "decimal", "bytea", "tstzrange"]) {
      expect(hasType(newest, name), name).toBe(true);
    }
  });

  test("knows an array by its element type", () => {
    expect(hasType(newest, "text[]")).toBe(true);
    expect(hasType(newest, "int[][]")).toBe(true);
  });

  test("a type that came later is missing from an older version", () => {
    expect(hasType(dialect("postgresql 13"), "int4multirange")).toBe(false);
    expect(hasType(dialect("postgresql 14"), "int4multirange")).toBe(true);
  });

  test("does not know a name that is no built-in type", () => {
    expect(hasType(newest, "mood")).toBe(false);
    expect(hasType(newest, "strng")).toBe(false);
  });
});

describe("canonicalType", () => {
  test("an alias, a serial and the type itself share a name", () => {
    expect(["int", "int4", "INTEGER", "serial", "serial4"].map(canonicalType)).toEqual(Array(5).fill("integer"));
    expect(["int8", "bigint", "bigserial", "serial8"].map(canonicalType)).toEqual(Array(4).fill("bigint"));
  });

  test("an array keeps its brackets", () => {
    expect(canonicalType("int4[]")).toBe("integer[]");
    expect(canonicalType("TEXT[][]")).toBe("text[][]");
  });

  test("a name it does not know comes back in lower case", () => {
    expect(canonicalType("Mood")).toBe("mood");
  });
});

describe("typeArrivesLater", () => {
  test("names the first version of a type this version lacks", () => {
    expect(typeArrivesLater(dialect("postgresql 13"), "int4multirange")).toBe(14);
    expect(typeArrivesLater(dialect("postgresql 13"), "INT4MULTIRANGE[]")).toBe(14);
  });

  test("says nothing for a type already here or no type at all", () => {
    expect(typeArrivesLater(dialect("postgresql 14"), "int4multirange")).toBeUndefined();
    expect(typeArrivesLater(dialect("postgresql 13"), "text")).toBeUndefined();
    expect(typeArrivesLater(dialect("postgresql 13"), "strng")).toBeUndefined();
  });
});

describe("sqlOf", () => {
  const fallback = dialect("postgresql 15");

  test("reads the key from YAML front matter", () => {
    expect(sqlOf("---\ntitle: x\nsql: postgresql 16\n---\nBody\n", fallback)).toEqual({ dialect: dialect("postgresql 16") });
  });

  test("reads the key from TOML front matter", () => {
    expect(sqlOf('+++\nsql = "postgresql 14"\n+++\nBody\n', fallback)).toEqual({ dialect: dialect("postgresql 14") });
  });

  test("a note without the key takes the default", () => {
    expect(sqlOf("---\ntitle: x\n---\nBody\n", fallback)).toEqual({ dialect: fallback });
    expect(sqlOf("Body\n", fallback)).toEqual({ dialect: fallback });
  });

  test("a dialect Margin does not know falls back and says so", () => {
    expect(sqlOf("---\nsql: oracle 19\n---\n", fallback)).toEqual({
      dialect: fallback,
      problem: 'Margin does not know the SQL dialect "oracle 19", so it checks this note as PostgreSQL 15.',
    });
  });

  test("a value that is not text says so too", () => {
    expect(sqlOf("---\nsql: 16\n---\n", fallback).problem).toBe('Margin does not know the SQL dialect "16", so it checks this note as PostgreSQL 15.');
  });

  test("front matter that does not parse takes the default without a word", () => {
    expect(sqlOf("---\nsql: [\n---\n", fallback)).toEqual({ dialect: fallback });
  });
});

describe("the SQLite dialect", () => {
  test("is named sqlite or sqlite3", () => {
    expect(parseDialect("sqlite")).toBe(sqliteDialect);
    expect(parseDialect(" SQLite3 ")).toBe(sqliteDialect);
    expect(dialectName(sqliteDialect)).toBe("SQLite");
  });

  test("takes any type, as SQLite does", () => {
    expect(hasType(sqliteDialect, "blob")).toBe(true);
    expect(hasType(sqliteDialect, "whatever you like")).toBe(true);
    expect(hasType(defaultDialect, "whatever you like")).toBe(false);
    expect(typeArrivesLater(sqliteDialect, "int4multirange")).toBeUndefined();
  });
});

describe("MySQL 8 and SQLite 3, which a schema can be copied for (M22.3)", () => {
  test("each names itself, and MySQL holds names to 64 characters", () => {
    expect(dialectName(mysqlDialect)).toBe("MySQL 8");
    expect(dialectName(sqliteDialect)).toBe("SQLite");
    expect(mysqlDialect).toMatchObject({ id: "mysql", version: 8, maxIdentifier: 64, anyType: false });
    expect(sqliteDialect).toMatchObject({ id: "sqlite", version: 3, anyType: true });
  });

  test("MySQL has its own types and not PostgreSQL's, and SQLite takes any word", () => {
    for (const type of ["int", "BIGINT", "decimal", "double", "datetime", "char", "varchar", "longblob", "text", "json", "boolean", "enum", "double precision"]) expect(hasType(mysqlDialect, type), type).toBe(true);
    for (const type of ["uuid", "jsonb", "timestamptz", "bytea", "interval", "inet", "serial8", "text[]"]) expect(hasType(mysqlDialect, type), type).toBe(false);
    expect(hasType(sqliteDialect, "uuid")).toBe(true);
  });

  test("every type the conversions write for MySQL is one MySQL has", () => {
    const written = translateFixtures.flatMap(({ mysql }) => [...mysql.sql.matchAll(/^ {2}`(?:[^`]|``)+` ([A-Z]+)/gm)].map((match) => match[1] ?? ""));
    expect(written.length).toBeGreaterThan(60);
    expect([...new Set(written)].filter((type) => !hasType(mysqlDialect, type))).toEqual([]);
  });

  // M51.1 changed this: the reader knows backticks and MySQL's keys, so a note can be marked as MySQL.
  test("a note can be marked as MySQL 8 or SQLite", () => {
    expect(parseDialect("mysql")).toBe(mysqlDialect);
    expect(parseDialect("mysql 8")).toBe(mysqlDialect);
    expect(parseDialect("sqlite")).toBe(sqliteDialect);
  });
});
