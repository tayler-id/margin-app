import { describe, expect, it } from "vitest";
import { compareSchemas } from "./compare";
import { parseDialect, sqliteDialect, type Dialect } from "./dialects";
import { importedBlock } from "./import";
import { parseSchema } from "./parse";

const postgres = (): Dialect => {
  const found = parseDialect("postgresql 17");
  if (!found) throw new Error("no PostgreSQL 17 dialect");
  return found;
};
const note = (sql: string) => `# Shop\n\n${importedBlock(sql)}\n`;
const server = (sql: string, dialect = postgres()) => parseSchema(importedBlock(sql), dialect);

/** Each finding as its rule, title, evidence, and the note text it points at. */
function differences(written: string, held: string, dialect?: Dialect) {
  const text = note(written);
  const { findings, serverOnly } = compareSchemas(parseSchema(text, postgres()), server(held, dialect), "staging");
  return { rows: findings.map(({ rule, title, evidence, span }) => [rule, title, evidence, text.slice(span.from, span.to)]), serverOnly };
}

const books = "CREATE TABLE books (id serial PRIMARY KEY, title character varying(200) NOT NULL, made timestamp with time zone);\nCREATE INDEX books_made ON public.books USING btree (made);\n";

describe("comparing a note with its server", () => {
  it("finds nothing when they match, through type aliases and schema names", () => {
    expect(differences("CREATE TABLE books (id serial PRIMARY KEY, title varchar(200) NOT NULL, made timestamptz);\nCREATE INDEX books_made ON books (made);", books)).toEqual({ rows: [], serverOnly: [] });
  });

  it("names a table the server lacks, at the table's name", () => {
    expect(differences("CREATE TABLE orders (id int);", books).rows).toEqual([["server-missing-table", "staging has no table orders", "observed", "orders"]]);
  });

  it("names a changed type, at the note's type", () => {
    expect(differences("CREATE TABLE books (id serial, title text, made timestamptz);", books).rows).toEqual([
      ["server-type", "books.title is text here and character varying(200) on staging", "observed", "text"],
    ]);
  });

  it("names a type whose size changed", () => {
    expect(differences("CREATE TABLE books (id serial, title varchar(100), made timestamptz);", books).rows).toEqual([
      ["server-type", "books.title is varchar(100) here and character varying(200) on staging", "observed", "varchar(100)"],
    ]);
  });

  it("knows an unnamed index by its table and columns", () => {
    const table = "CREATE TABLE books (id serial, title varchar(200), made timestamptz);";
    expect(differences(`${table}\nCREATE INDEX ON books (made);`, books).rows).toEqual([]);
    expect(differences(`${table}\nCREATE INDEX ON books (title);`, books).rows).toEqual([["server-missing-index", "staging has no index on books(title)", "observed", "CREATE INDEX ON books (title);"]]);
  });

  it("names a missing column, at the column", () => {
    expect(differences("CREATE TABLE books (id serial, title varchar(200), made timestamptz, pages int);", books).rows).toEqual([
      ["server-missing-column", "staging has no column books.pages", "observed", "pages"],
    ]);
  });

  it("names a missing index, at the index's name", () => {
    expect(differences("CREATE TABLE books (id serial, title varchar(200), made timestamptz);\nCREATE INDEX books_made ON books (made);\nCREATE INDEX books_title ON books (title);", books).rows).toEqual([
      ["server-missing-index", "staging has no index books_title", "observed", "books_title"],
    ]);
  });

  it("lists the tables only the server holds", () => {
    expect(differences("CREATE TABLE books (id serial, title varchar(200), made timestamptz);", `${books}CREATE TABLE audit (at timestamptz);\n`).serverOnly).toEqual(["audit"]);
  });

  it("leaves a table's columns alone when an ALTER the note cannot read touches it", () => {
    expect(differences("CREATE TABLE books (id serial, pages int);\nALTER TABLE books RENAME COLUMN pages TO leaves;", books).rows).toEqual([]);
  });

  it("reads a SQLite server's types as written", () => {
    expect(differences("CREATE TABLE notes (id integer, body text);", "CREATE TABLE notes (id INTEGER PRIMARY KEY, body BLOB);\n", sqliteDialect).rows).toEqual([
      ["server-type", "notes.body is text here and BLOB on staging", "observed", "text"],
    ]);
  });
});
