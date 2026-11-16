import { expect, test } from "vitest";
import { readable, sqlBlocks } from "./blocks";
import { defaultDialect } from "./dialects";
import { parseSchema } from "./parse";

// M20-P2-2 and M21-P3-2: a sql block in a list item, under a nested list or in a quote is a sql block,
// as the editor's own parse has it, so completion, hover, the check and the abbreviation agree.

const tables = (note: string) => [...parseSchema(note, defaultDialect).tables.keys()];
const insides = (note: string) => sqlBlocks(note).map(({ from, to }) => readable(note).slice(from, to));

test("a fence on a list item's line or under a nested list opens a sql block, and a fence indented four spaces at the top is code", () => {
  expect(insides("- ```sql\n  CREATE TABLE a (id int);\n  ```\n")).toEqual(["  CREATE TABLE a (id int);\n"]);
  expect(tables("- one\n  - two\n\n      ```sql\n      CREATE TABLE c (id int);\n      ```\n")).toEqual(["c"]);
  expect(tables("Text\n\n    ```sql\n    CREATE TABLE d (id int);\n    ```\n")).toEqual([]);
});

test("a fence in a quote opens a sql block whose quote marks read as spaces, and it ends where the quote does", () => {
  expect(insides("> ```sql\n> CREATE TABLE q (id int);\n> ```\n")).toEqual(["  CREATE TABLE q (id int);\n"]);
  expect(tables("> ```sql\n> CREATE TABLE q (id int);\n> ```\n")).toEqual(["q"]);
  expect(insides("> ```sql\n> CREATE TABLE r (id int);\nAfter\n```\n")).toEqual(["  CREATE TABLE r (id int);\n"]);
  expect(readable("Plain > text\n")).toBe("Plain > text\n");
});

// M20-P3-2: a quoted name that holds a dot is one name, not a schema and a table.
test("a quoted name with a dot in it and the qualified name it spells are two tables", () => {
  expect(tables("```sql\nCREATE TABLE \"a.b\" (x int);\nCREATE TABLE a.b (y int);\n```\n")).toEqual(['"a.b"', "a.b"]);
});
