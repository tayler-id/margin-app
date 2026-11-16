import { expect, test } from "vitest";
import { copiedDescription, dbmlOf, dictionaryOf } from "./describe";

const lines = (...text: string[]): string => text.join("\n");
const fence = (sql: string): string => "```sql\n" + sql + "\n```\n";

/** One schema with most of what M20 reads. The sql block starts on the note's first line, so a statement's line is its own plus one. */
const shop = fence(
  lines(
    "CREATE TYPE mood AS ENUM ('sad', 'ok', 'it''s fine');",
    "CREATE TABLE users (",
    "  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),",
    "  email text NOT NULL UNIQUE,",
    "  name varchar(80) DEFAULT 'it''s',",
    "  feeling mood NOT NULL DEFAULT 'ok',",
    "  joined timestamp with time zone NOT NULL DEFAULT now(),",
    "  score numeric(10, 2) DEFAULT -1.5,",
    "  tags text[],",
    "  active boolean NOT NULL DEFAULT true",
    ");",
    "COMMENT ON TABLE users IS 'People who can sign in';",
    "COMMENT ON COLUMN users.email IS 'Login name, it''s unique';",
    "CREATE TABLE orders (",
    "  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,",
    "  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,",
    "  team_id integer,",
    "  region text,",
    "  total numeric(10, 2) NOT NULL,",
    "  CONSTRAINT fk_orders_team FOREIGN KEY (team_id, region) REFERENCES teams (id, region) ON UPDATE NO ACTION DEFERRABLE,",
    "  CONSTRAINT ck_orders_total CHECK (total >= 0),",
    "  UNIQUE (team_id, region)",
    ");",
    "CREATE TABLE teams (id integer, region text, PRIMARY KEY (id, region));",
    "CREATE INDEX idx_orders_user ON orders (user_id);",
    "CREATE UNIQUE INDEX idx_orders_total ON orders (total DESC, lower(region));",
    "CREATE INDEX idx_orders_open ON orders (team_id) WHERE total > 0;",
    "CREATE INDEX idx_orders_hash ON orders USING hash (region);",
    "SELECT 1;",
  ),
);

test("a schema as DBML: enums, tables with their settings, indexes and checks in their blocks, then each reference", () => {
  expect(dbmlOf(shop)).toEqual({
    text: lines(
      "enum mood {",
      "  sad",
      "  ok",
      '  "it\'s fine"',
      "}",
      "",
      "Table users {",
      "  id uuid [pk, default: `gen_random_uuid()`]",
      "  email text [not null, unique, note: 'Login name, it\\'s unique']",
      "  name varchar(80) [default: 'it\\'s']",
      "  feeling mood [not null, default: 'ok']",
      '  joined "timestamp with time zone" [not null, default: `now()`]',
      "  score numeric(10,2) [default: `-1.5`]",
      '  tags "text[]"',
      "  active boolean [not null, default: true]",
      "",
      "  Note: 'People who can sign in'",
      "}",
      "",
      "Table orders {",
      "  id bigint [pk, increment]",
      "  user_id uuid [not null]",
      "  team_id integer",
      "  region text",
      "  total numeric(10,2) [not null]",
      "",
      "  indexes {",
      "    (team_id, region) [unique]",
      "    user_id [name: 'idx_orders_user']",
      "    (total [desc], `lower(region)`) [unique, name: 'idx_orders_total']",
      "    region [type: hash, name: 'idx_orders_hash']",
      "  }",
      "",
      "  checks {",
      "    `total >= 0` [name: 'ck_orders_total']",
      "  }",
      "}",
      "",
      "Table teams {",
      "  id integer",
      "  region text",
      "",
      "  indexes {",
      "    (id, region) [pk]",
      "  }",
      "}",
      "",
      // Many orders to one user, who must be there.
      "Ref: orders.user_id > users.id [delete: cascade]",
      // One to one, since the pair is unique, and DBML takes the second side as the key's. The team may be absent.
      "Ref fk_orders_team: teams.(id, region) ?- orders.(team_id, region) [update: no action]",
    ),
    left: [
      { what: "An array type is written in quotes, which DBML's documentation does not cover", lines: [10] },
      { what: "DEFERRABLE is left out", lines: [21] },
      { what: "An index with a WHERE is left out", lines: [28] },
      { what: "A query is left out", lines: [30] },
    ],
  });
});

test("a schema as a data dictionary: a heading, the table's comment and one row a column", () => {
  expect(dictionaryOf(shop)).toEqual({
    text: lines(
      "## users",
      "",
      "People who can sign in",
      "",
      "| Column | Type | Null | Default | Keys | Comment |",
      "| --- | --- | --- | --- | --- | --- |",
      "| id | uuid | no | `gen_random_uuid()` | PK |  |",
      "| email | text | no |  | UK | Login name, it's unique |",
      "| name | varchar(80) | yes | `'it''s'` |  |  |",
      "| feeling | mood | no | `'ok'` |  |  |",
      "| joined | timestamp with time zone | no | `now()` |  |  |",
      "| score | numeric(10, 2) | yes | `-1.5` |  |  |",
      "| tags | text[] | yes |  |  |  |",
      "| active | boolean | no | `true` |  |  |",
      "",
      "## orders",
      "",
      "| Column | Type | Null | Default | Keys | Comment |",
      "| --- | --- | --- | --- | --- | --- |",
      "| id | bigint | no | `GENERATED ALWAYS AS IDENTITY` | PK |  |",
      "| user_id | uuid | no |  | FK users.id |  |",
      "| team_id | integer | yes |  | UK (team_id, region), FK teams (id, region) |  |",
      "| region | text | yes |  | UK (team_id, region), FK teams (id, region) |  |",
      "| total | numeric(10, 2) | no |  |  |  |",
      "",
      "## teams",
      "",
      "| Column | Type | Null | Default | Keys | Comment |",
      "| --- | --- | --- | --- | --- | --- |",
      "| id | integer | no |  | PK |  |",
      "| region | text | no |  | PK |  |",
    ),
    left: [
      { what: "The values of an enum are left out", lines: [2] },
      { what: "What a reference does on delete or update is left out", lines: [17, 21] },
      { what: "DEFERRABLE is left out", lines: [21] },
      { what: "A CHECK is left out", lines: [22] },
      { what: "An index is left out", lines: [26, 27, 28, 29] },
      { what: "A query is left out", lines: [30] },
    ],
  });
});

test("names, defaults and comments that need care, and what neither format can hold", () => {
  const odd = fence(
    lines(
      'CREATE TABLE public."Order Items" ("line no" integer PRIMARY KEY, "a|b" text DEFAULT \'x|y\', note text DEFAULT \'back\\slash\', boss integer REFERENCES people, during tsrange, EXCLUDE USING gist (during WITH &&));',
      "CREATE TABLE people (id integer PRIMARY KEY, upper_name text GENERATED ALWAYS AS (upper(name)) STORED, name text COLLATE \"C\" COMPRESSION lz4);",
      "COMMENT ON TABLE people IS 'Line one\nLine two';",
      "CREATE VIEW grown AS SELECT * FROM people;",
    ),
  );
  expect(dbmlOf(odd)).toEqual({
    text: lines(
      'Table public."Order Items" {',
      '  "line no" integer [pk]',
      "  \"a|b\" text [default: 'x|y']",
      "  note text [default: 'back\\\\slash']",
      "  boss integer",
      "  during tsrange",
      "}",
      "",
      "Table people {",
      "  id integer [pk]",
      "  upper_name text",
      "  name text",
      "",
      "  Note: 'Line one Line two'",
      "}",
      "",
      // A reference with no column goes to the table's key. Many to one, and the boss may be absent.
      'Ref: public."Order Items".boss >? people.id',
    ),
    left: [
      { what: "A table's name is written in quotes, which DBML's documentation shows for a column only", lines: [2] },
      { what: "An EXCLUDE constraint is left out", lines: [2] },
      { what: "GENERATED ALWAYS AS (upper(name)) STORED is left out", lines: [3] },
      { what: "COLLATE is left out", lines: [3] },
      { what: "COMPRESSION lz4 is left out", lines: [3] },
      { what: "A statement Margin could not read is left out", lines: [6] },
    ],
  });
  expect(dictionaryOf(odd)?.left).toEqual([
    { what: "An EXCLUDE constraint is left out", lines: [2] },
    { what: "COLLATE is left out", lines: [3] },
    { what: "COMPRESSION lz4 is left out", lines: [3] },
    { what: "A statement Margin could not read is left out", lines: [6] },
  ]);
  expect(dictionaryOf(odd)?.text).toBe(
    lines(
      "## public.Order Items",
      "",
      "| Column | Type | Null | Default | Keys | Comment |",
      "| --- | --- | --- | --- | --- | --- |",
      "| line no | integer | no |  | PK |  |",
      "| a\\|b | text | yes | `'x\\|y'` |  |  |",
      "| note | text | yes | `'back\\slash'` |  |  |",
      "| boss | integer | yes |  | FK people |  |",
      "| during | tsrange | yes |  |  |  |",
      "",
      "## people",
      "",
      "Line one Line two",
      "",
      "| Column | Type | Null | Default | Keys | Comment |",
      "| --- | --- | --- | --- | --- | --- |",
      "| id | integer | no |  | PK |  |",
      "| upper_name | text | yes | `GENERATED ALWAYS AS (upper(name)) STORED` |  |  |",
      "| name | text | yes |  |  |  |",
    ),
  );
});

test("a note with no table has nothing to describe, and a table is described once with every ALTER TABLE in it", () => {
  expect(dbmlOf("Just words.\n")).toBeNull();
  expect(dictionaryOf(fence("SELECT 1;"))).toBeNull();
  const note = fence("CREATE TABLE t (a integer);") + "\nLater.\n\n" + fence("ALTER TABLE t ADD COLUMN b text NOT NULL;\nCREATE TABLE gone (a integer);\nDROP TABLE gone;");
  expect(dbmlOf(note)).toEqual({ text: lines("Table t {", "  a integer", "  b text [not null]", "}"), left: [] });
  expect(dictionaryOf(note)?.text).toBe(lines("## t", "", "| Column | Type | Null | Default | Keys | Comment |", "| --- | --- | --- | --- | --- | --- |", "| a | integer | yes |  |  |  |", "| b | text | no |  |  |  |"));
});

test("what is copied leads with what was left out, in the format's own comments", () => {
  const left = [
    { what: "An index is left out", lines: [4, 9] },
    { what: "A query is left out", lines: [12] },
  ];
  expect(copiedDescription({ text: "Table t {\n}", left }, "dbml")).toBe("// From the note's SQL, as DBML. 2 things changed or left out:\n//   An index is left out (lines 4, 9).\n//   A query is left out (line 12).\n\nTable t {\n}\n");
  expect(copiedDescription({ text: "Table t {\n}", left: [] }, "dbml")).toBe("// From the note's SQL, as DBML. Nothing was left out.\n\nTable t {\n}\n");
  expect(copiedDescription({ text: "## t", left: left.slice(1) }, "dictionary")).toBe("<!-- From the note's SQL. 1 thing left out:\n  A query is left out (line 12).\n-->\n\n## t\n");
  expect(copiedDescription({ text: "## t", left: [] }, "dictionary")).toBe("## t\n");
});

test("a double quote in a name becomes a single quote in DBML, which has no way to write one, and the copy says so", () => {
  expect(dbmlOf(fence('CREATE TABLE "a ""b""" (\n  "say ""hi""" integer\n);'))).toEqual({
    text: lines("Table \"a 'b'\" {", "  \"say 'hi'\" integer", "}"),
    left: [
      { what: "A table's name is written in quotes, which DBML's documentation shows for a column only", lines: [2] },
      { what: "A double quote in a name is written as a single quote, since DBML has no way to write one", lines: [2, 3] },
    ],
  });
});

test("text from the note that spans lines stays inside the comment that lists it, and cannot end the dictionary's comment early (M22.F1)", () => {
  const note = fence('create table t (a int compression "-->", b int generated always as (\n a + 1\n ) stored)\n partition by range (a,\n b);');
  const dbml = dbmlOf(note);
  const dictionary = dictionaryOf(note);
  if (!dbml || !dictionary) throw new Error("the note has a table");
  const copied = copiedDescription(dbml, "dbml");
  const head = copied.slice(0, copied.indexOf("\n\n")).split("\n");
  expect(head.filter((line) => !line.startsWith("//"))).toEqual([]);
  expect(head).toContain("//   generated always as ( a + 1 ) stored is left out (line 2).");
  expect(head).toContain("//   partition by range (a, b) is left out (line 2).");
  const page = copiedDescription(dictionary, "dictionary");
  // One comment, closed once, with the table after it.
  expect(page.split("-->")).toHaveLength(2);
  expect(page.slice(0, page.indexOf("-->"))).toContain('  compression "-- >" is left out (line 2).');
  expect(page.slice(page.indexOf("-->"))).toContain("## t");
});

// M22-P3.5: a table's comment is a paragraph, so what Markdown starts a line with is escaped, and a pipe is not.
test("a table's comment that starts like a heading or a list item stays a paragraph, a pipe in it stays a pipe, and a default with a backtick keeps its code span whole", () => {
  const note = fence(lines("CREATE TABLE t (n text DEFAULT 'a`b');", "COMMENT ON TABLE t IS '# not a heading | still the comment';", "CREATE TABLE u (id int);", "COMMENT ON TABLE u IS '- not a list';"));
  const text = dictionaryOf(note)?.text ?? "";
  expect(text).toContain("\\# not a heading | still the comment");
  expect(text).toContain("\\- not a list");
  expect(text).toContain("`` 'a`b' ``");
});
