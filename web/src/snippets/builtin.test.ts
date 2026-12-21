import { expect, test } from "vitest";
import { defaultSchemaConfig, takenGroupNames } from "../schema/config";
import { builtinSnippets, sqlSnippets, triggered, type Snippet } from "./builtin";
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

const printed = (snippets: readonly Snippet[]): Record<string, string> => Object.fromEntries(snippets.map(({ trigger, parts }) => [trigger, expandSnippet(parts, values).text]));
const stopsOf = (snippets: readonly Snippet[], trigger: string) => {
  const found = snippets.find((each) => each.trigger === trigger);
  if (!found) throw new Error(`no snippet ${trigger}`);
  return expandSnippet(found.parts, values).stops;
};

test("with the default convention and no tables, the snippets are the seven M18.2 shipped, part for part", () => {
  expect(sqlSnippets(defaultSchemaConfig, [])).toEqual(builtinSnippets);
  // The bodies as M18.2 wrote them out, so a name's second part is a mirror and not a second field.
  const shipped = [
    "CREATE TABLE ${1:name} (\n  ${2:id} ${3|bigint,uuid,integer,text|} NOT NULL,\n  $0\n  CONSTRAINT pk_$1 PRIMARY KEY ($2)\n);",
    "CONSTRAINT pk_${1:table} PRIMARY KEY (${2:id})",
    "CONSTRAINT fk_${1:table}_${2:column} FOREIGN KEY ($2) REFERENCES ${3:other} (${4:id}) ON DELETE ${5|NO ACTION,CASCADE,SET NULL,RESTRICT|}",
    "CONSTRAINT uq_${1:table}_${2:column} UNIQUE ($2)",
    "CONSTRAINT ck_${1:table}_${2:rule} CHECK (${3:condition})",
    "CREATE INDEX idx_${1:table}_${2:column} ON $1 ($2);",
    "created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,\nupdated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP",
  ];
  expect(builtinSnippets.map(({ parts }) => parts)).toEqual(shipped.map(parseSnippet));
});

test("each constraint and index is named by the convention's pattern", () => {
  const naming = { pk: "{table}_pkey", fk: "{table}_{column}_fkey", unique: "{table}_{column}_key", index: "{column}_on_{table}", check: "{table}_{rule}_check" };
  expect(printed(sqlSnippets({ naming, groups: defaultSchemaConfig.groups }, []))).toEqual({
    table: "CREATE TABLE name (\n  id bigint NOT NULL,\n  \n  CONSTRAINT name_pkey PRIMARY KEY (id)\n);",
    pk: "CONSTRAINT table_pkey PRIMARY KEY (id)",
    fk: "CONSTRAINT table_column_fkey FOREIGN KEY (column) REFERENCES other (id) ON DELETE NO ACTION",
    uq: "CONSTRAINT table_column_key UNIQUE (column)",
    check: "CONSTRAINT table_rule_check CHECK (condition)",
    idx: "CREATE INDEX column_on_table ON table (column);",
    audit: "created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,\nupdated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP",
  });
});

test("a name's parts stay the snippet's fields in their order, table then column, wherever the pattern puts them", () => {
  const naming = { ...defaultSchemaConfig.naming, index: "{column}_on_{table}", pk: "pk" };
  const snippets = sqlSnippets({ naming, groups: {} }, []);
  // "CREATE INDEX column_on_table ON table (column);": the table at 23 and 32, the column at 13 and 39.
  expect(stopsOf(snippets, "idx")).toEqual([
    { index: 1, ranges: [{ from: 23, to: 28 }, { from: 32, to: 37 }] },
    { index: 2, ranges: [{ from: 13, to: 19 }, { from: 39, to: 45 }] },
    { index: 0, ranges: [{ from: 47, to: 47 }] },
  ]);
  // A pattern with no part at all still leaves the key's own fields: "CONSTRAINT pk PRIMARY KEY (id)".
  expect(printed(snippets).pk).toBe("CONSTRAINT pk PRIMARY KEY (id)");
  expect(stopsOf(snippets, "pk")).toEqual([
    { index: 2, ranges: [{ from: 27, to: 29 }] },
    { index: 0, ranges: [{ from: 30, to: 30 }] },
  ]);
});

test("a foreign key offers the note's tables, and their columns with each table's key first", () => {
  const tables = [
    { name: "users", columns: ["id", "email"], key: ["id"] },
    { name: "teams", columns: ["name", "slug", "id"], key: ["slug"] },
  ];
  const fk = stopsOf(sqlSnippets(defaultSchemaConfig, tables), "fk");
  expect(fk.map(({ index, choices }) => [index, choices])).toEqual([
    [1, undefined],
    [2, undefined],
    [3, ["users", "teams"]],
    [4, ["id", "slug", "email", "name"]],
    [5, ["NO ACTION", "CASCADE", "SET NULL", "RESTRICT"]],
    [0, undefined],
  ]);
  expect(printed(sqlSnippets(defaultSchemaConfig, tables)).fk).toBe("CONSTRAINT fk_table_column FOREIGN KEY (column) REFERENCES users (id) ON DELETE NO ACTION");
  // A name that the choice syntax cannot hold is left out, and with none left the fields are plain ones.
  expect(stopsOf(sqlSnippets(defaultSchemaConfig, [{ name: "odd,name", columns: ["a|b"], key: [] }]), "fk").map(({ index, choices }) => [index, choices])).toEqual([[1, undefined], [2, undefined], [3, undefined], [4, undefined], [5, ["NO ACTION", "CASCADE", "SET NULL", "RESTRICT"]], [0, undefined]]);
});

test("each group of the settings is a snippet that prints its columns, with its name as the trigger", () => {
  const groups = { audit: ["created_at timestamptz NOT NULL DEFAULT now()"], soft_delete: ["deleted_at timestamptz", "deleted_by bigint"], cost: ["price numeric DEFAULT 0 CHECK (price >= 0) -- in $1 or ${USD}"] };
  const snippets = sqlSnippets({ naming: defaultSchemaConfig.naming, groups }, []);
  expect(snippets.slice(6).map(({ trigger, name, scope }) => [trigger, name, scope])).toEqual([
    ["audit", "Audit columns", sql],
    ["soft_delete", "Soft delete columns", sql],
    ["cost", "Cost columns", sql],
  ]);
  expect(printed(snippets)).toMatchObject({
    audit: "created_at timestamptz NOT NULL DEFAULT now()",
    soft_delete: "deleted_at timestamptz,\ndeleted_by bigint",
    // What would be a field in a snippet's body, $1 and ${USD}, is those characters in a group's column.
    cost: "price numeric DEFAULT 0 CHECK (price >= 0) -- in $1 or ${USD}",
  });
  expect(stopsOf(snippets, "cost")).toEqual([{ index: 0, ranges: [{ from: 61, to: 61 }] }]);
});

test("the names a group cannot take are the triggers of the sql snippets that are not groups", () => {
  const groups = Object.keys(defaultSchemaConfig.groups);
  expect(takenGroupNames).toEqual(["table", "pk", "fk", "uq", "check", "idx"]);
  expect(sqlSnippets(defaultSchemaConfig, []).map(({ trigger }) => trigger).filter((trigger) => !groups.includes(trigger))).toEqual(takenGroupNames);
});
