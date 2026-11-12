import { expect, test } from "vitest";
import { builtinSnippets, triggered, type Snippet } from "./builtin";
import { expandSnippet } from "./expand";
import { parseSnippet } from "./parse";

const values = { TITLE: "", DATE: "", TIME: "", CLIPBOARD: "" };
const sql = { fence: "sql" } as const;

test("the built-in snippets are the seven for a sql block, with these triggers", () => {
  expect(builtinSnippets.map(({ trigger, name, scope }) => [trigger, name, scope])).toEqual([
    ["table", "Table", sql],
    ["pk", "Primary key", sql],
    ["fk", "Foreign key", sql],
    ["uq", "Unique constraint", sql],
    ["check", "Check constraint", sql],
    ["idx", "Index", sql],
    ["audit", "Audit columns", sql],
  ]);
});

test("each built-in snippet prints this text before any field is filled", () => {
  const text = Object.fromEntries(builtinSnippets.map(({ trigger, parts }) => [trigger, expandSnippet(parts, values).text]));
  expect(text).toEqual({
    table: "CREATE TABLE name (\n  id bigint NOT NULL,\n  \n  CONSTRAINT pk_name PRIMARY KEY (id)\n);",
    pk: "CONSTRAINT pk_table PRIMARY KEY (id)",
    fk: "CONSTRAINT fk_table_column FOREIGN KEY (column) REFERENCES other (id) ON DELETE NO ACTION",
    uq: "CONSTRAINT uq_table_column UNIQUE (column)",
    check: "CONSTRAINT ck_table_rule CHECK (condition)",
    idx: "CREATE INDEX idx_table_column ON table (column);",
    audit: "created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,\nupdated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP",
  });
});

test("the fields of a table are its name, its key and the key's type, with the name and key linked", () => {
  const table = builtinSnippets.find(({ trigger }) => trigger === "table");
  expect(table && expandSnippet(table.parts, values).stops).toEqual([
    {
      index: 1,
      ranges: [
        { from: 13, to: 17 },
        { from: 61, to: 65 },
      ],
    },
    {
      index: 2,
      ranges: [
        { from: 22, to: 24 },
        { from: 79, to: 81 },
      ],
    },
    { index: 3, ranges: [{ from: 25, to: 31 }], choices: ["bigint", "uuid", "integer", "text"] },
    { index: 0, ranges: [{ from: 44, to: 44 }] },
  ]);
});

test("a foreign key offers what happens on delete", () => {
  const fk = builtinSnippets.find(({ trigger }) => trigger === "fk");
  expect(fk && expandSnippet(fk.parts, values).stops.at(-2)).toEqual({ index: 5, ranges: [{ from: 80, to: 89 }], choices: ["NO ACTION", "CASCADE", "SET NULL", "RESTRICT"] });
});

const made = (name: string, trigger: string, scope: Snippet["scope"] = sql): Snippet => ({ name, trigger, parts: parseSnippet(name), scope });

test("a trigger matches at the end of the text before the caret, where a word starts", () => {
  const list = [made("Key", "pk")];
  expect(triggered(list, "pk", sql)?.name).toBe("Key");
  expect(triggered(list, "  id bigint, pk", sql)?.name).toBe("Key");
  expect(triggered(list, "(pk", sql)?.name).toBe("Key");
  expect(triggered(list, "xpk", sql)).toBeNull();
  expect(triggered(list, "x_pk", sql)).toBeNull();
  expect(triggered(list, "9pk", sql)).toBeNull();
  expect(triggered(list, "pk ", sql)).toBeNull();
  expect(triggered(list, "", sql)).toBeNull();
});

test("a trigger matches only in its own scope", () => {
  const list = [made("Key", "pk"), made("Signature", "sig", "prose")];
  expect(triggered(list, "pk", "prose")).toBeNull();
  expect(triggered(list, "pk", { fence: "js" })).toBeNull();
  expect(triggered(list, "sig", "prose")?.name).toBe("Signature");
  expect(triggered(list, "sig", sql)).toBeNull();
});

test("the longest trigger wins, and of two equal ones the later in the list", () => {
  expect(triggered([made("Long", "apk"), made("Short", "pk")], "apk", sql)?.name).toBe("Long");
  expect(triggered([made("Short", "pk"), made("Long", ";pk")], "x ;pk", sql)?.name).toBe("Long");
  expect(triggered([made("First", "pk"), made("Second", "pk")], "pk", sql)?.name).toBe("Second");
});

test("a snippet with no trigger never matches", () => {
  expect(triggered([made("Row", "")], "anything", sql)).toBeNull();
  expect(triggered([made("Row", "")], "", sql)).toBeNull();
});
