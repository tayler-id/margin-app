import { describe, expect, test } from "vitest";
import { defaultDialect, parseDialect } from "../dialects";
import { parseSchema } from "../parse";
import { checkSchema } from "./index";
import type { RuleId } from "./rule";

type Row = [rule: RuleId, severity: string, at: string, title: string];

function rows(sql: string, dialect = "postgresql 17"): Row[] {
  const note = `\`\`\`sql\n${sql}\n\`\`\`\n`;
  const found = checkSchema(parseSchema(note, parseDialect(dialect) ?? defaultDialect));
  return found.map(({ rule, severity, span, title }) => [rule, severity, note.slice(span.from, span.to), title]);
}

const ofRule = (rule: RuleId, sql: string, dialect?: string): Row[] => rows(sql, dialect).filter((row) => row[0] === rule);

describe("every finding", () => {
  test("is structural and explains itself", () => {
    const note = "```sql\nCREATE TABLE a (b_id int REFERENCES b (id));\n```\n";
    const [first] = checkSchema(parseSchema(note, defaultDialect));
    expect(first).toMatchObject({ evidence: "structural", category: "reference", explanation: "This note has no table named b, so Margin cannot check this reference." });
  });

  test("come in note order", () => {
    const found = rows("CREATE TABLE a (x strng, x int);\nCREATE INDEX i ON gone (y);");
    expect(found.map(([rule]) => rule)).toEqual(["unknown-type", "duplicate-name", "missing-table"]);
  });

  test("a clean schema has none", () => {
    expect(rows("CREATE TYPE mood AS ENUM ('a');\nCREATE TABLE users (id bigint PRIMARY KEY, m mood NOT NULL);\nCREATE TABLE posts (id bigserial PRIMARY KEY, user_id bigint NOT NULL REFERENCES users (id));\nCREATE INDEX posts_user ON posts (user_id);\nALTER TABLE posts ADD CONSTRAINT posts_one UNIQUE (user_id);")).toEqual([]);
  });
});

describe("missing-table", () => {
  test("a foreign key to a table the note lacks", () => {
    expect(ofRule("missing-table", "CREATE TABLE a (b_id int REFERENCES b (id));")).toEqual([["missing-table", "warning", "b", "No table named b"]]);
  });

  test("an index on a table the note lacks", () => {
    expect(ofRule("missing-table", "CREATE INDEX i ON gone (a);")).toEqual([["missing-table", "warning", "gone", "No table named gone"]]);
  });

  test("an added constraint on a table the note lacks", () => {
    expect(ofRule("missing-table", "ALTER TABLE gone ADD CONSTRAINT c UNIQUE (a);")).toEqual([["missing-table", "warning", "gone", "No table named gone"]]);
  });

  test("a table in a later block or statement counts", () => {
    expect(ofRule("missing-table", "CREATE TABLE a (b_id int REFERENCES b (id));\nCREATE TABLE b (id int PRIMARY KEY);")).toEqual([]);
  });

  test("names fold before they compare", () => {
    expect(ofRule("missing-table", 'CREATE TABLE Users (id int);\nCREATE INDEX i ON public.USERS (id);')).toEqual([]);
    expect(ofRule("missing-table", 'CREATE TABLE "Users" (id int);\nCREATE INDEX i ON users (id);')).toEqual([["missing-table", "warning", "users", "No table named users"]]);
  });

  test("a table or view in a statement Margin keeps as written counts", () => {
    expect(ofRule("missing-table", "CREATE MATERIALIZED VIEW totals AS SELECT 1;\nCREATE INDEX i ON totals (a);")).toEqual([]);
    expect(ofRule("missing-table", "CREATE TABLE copy AS SELECT 1;\nCREATE INDEX i ON copy (a);")).toEqual([]);
    expect(ofRule("missing-table", "CREATE TABLE half (id int\n;\nCREATE INDEX i ON half (a);")).toEqual([]);
  });
});

describe("missing-column", () => {
  test("a key on a column the table lacks", () => {
    expect(ofRule("missing-column", "CREATE TABLE a (id int, PRIMARY KEY (idd));")).toEqual([["missing-column", "error", "idd", "a has no column idd"]]);
    expect(ofRule("missing-column", "CREATE TABLE a (id int, UNIQUE (id, nope));")).toEqual([["missing-column", "error", "nope", "a has no column nope"]]);
  });

  test("a foreign key's own column", () => {
    expect(ofRule("missing-column", "CREATE TABLE b (id int PRIMARY KEY);\nCREATE TABLE a (id int, FOREIGN KEY (nope) REFERENCES b (id));")).toEqual([["missing-column", "error", "nope", "a has no column nope"]]);
  });

  test("the column a foreign key points at", () => {
    expect(ofRule("missing-column", "CREATE TABLE b (id int);\nCREATE TABLE a (b_id int REFERENCES b (nope));")).toEqual([["missing-column", "error", "nope", "b has no column nope"]]);
  });

  test("a foreign key with no column list needs a primary key to point at", () => {
    expect(ofRule("missing-column", "CREATE TABLE b (id int);\nCREATE TABLE a (b_id int REFERENCES b);")).toEqual([["missing-column", "error", "b", "b has no primary key"]]);
    expect(ofRule("missing-column", "CREATE TABLE b (id int PRIMARY KEY);\nCREATE TABLE a (b_id int REFERENCES b);")).toEqual([]);
  });

  test("a primary key added later counts", () => {
    expect(ofRule("missing-column", "CREATE TABLE b (id int);\nCREATE TABLE a (b_id int REFERENCES b);\nALTER TABLE b ADD CONSTRAINT b_pk PRIMARY KEY (id);")).toEqual([]);
  });

  test("an index on a column the table lacks, and a plain expression is left alone", () => {
    expect(ofRule("missing-column", "CREATE TABLE a (id int);\nCREATE INDEX i ON a (nope, lower(other));")).toEqual([["missing-column", "error", "nope", "a has no column nope"]]);
  });

  test("an index's INCLUDE list", () => {
    expect(ofRule("missing-column", "CREATE TABLE a (id int);\nCREATE INDEX i ON a (id) INCLUDE (nope);")).toEqual([["missing-column", "error", "nope", "a has no column nope"]]);
  });

  test("an added constraint", () => {
    expect(ofRule("missing-column", "CREATE TABLE a (id int);\nALTER TABLE a ADD CONSTRAINT c UNIQUE (nope);")).toEqual([["missing-column", "error", "nope", "a has no column nope"]]);
  });

  test("a table whose columns come from elsewhere is not checked", () => {
    expect(ofRule("missing-column", "CREATE TABLE p (id int);\nCREATE TABLE c PARTITION OF p FOR VALUES IN (1);\nCREATE INDEX i ON c (id);")).toEqual([]);
    expect(ofRule("missing-column", "CREATE TABLE p (id int);\nCREATE TABLE c (extra int) INHERITS (p);\nCREATE INDEX i ON c (id);")).toEqual([]);
  });

  test("names fold before they compare", () => {
    expect(ofRule("missing-column", 'CREATE TABLE a (Id int, "Other" int, PRIMARY KEY (ID), UNIQUE ("Other"));')).toEqual([]);
    expect(ofRule("missing-column", 'CREATE TABLE a ("Other" int, UNIQUE (other));')).toEqual([["missing-column", "error", "other", "a has no column other"]]);
  });

  test("a table the note lacks is the other rule's finding", () => {
    expect(ofRule("missing-column", "CREATE INDEX i ON gone (a);")).toEqual([]);
  });
});

describe("foreign-key-types", () => {
  test("a column whose type differs from what it references", () => {
    expect(ofRule("foreign-key-types", "CREATE TABLE b (id bigint PRIMARY KEY);\nCREATE TABLE a (b_id text REFERENCES b (id));")).toEqual([["foreign-key-types", "warning", "b_id", "b_id is text, and b.id is bigint"]]);
  });

  test("compares against the primary key when no column is named", () => {
    expect(ofRule("foreign-key-types", "CREATE TABLE b (id uuid PRIMARY KEY);\nCREATE TABLE a (b_id int REFERENCES b);")).toEqual([["foreign-key-types", "warning", "b_id", "b_id is int, and b.id is uuid"]]);
  });

  test("each pair of a composite key", () => {
    expect(ofRule("foreign-key-types", "CREATE TABLE b (x int, y text, PRIMARY KEY (x, y));\nCREATE TABLE a (p int, q int, FOREIGN KEY (p, q) REFERENCES b (x, y));")).toEqual([["foreign-key-types", "warning", "q", "q is int, and b.y is text"]]);
  });

  test("two lists of different lengths", () => {
    expect(ofRule("foreign-key-types", "CREATE TABLE b (x int, y int);\nCREATE TABLE a (p int, FOREIGN KEY (p) REFERENCES b (x, y));")).toEqual([["foreign-key-types", "warning", "FOREIGN KEY (p) REFERENCES b (x, y)", "This key has 1 column and points at 2"]]);
  });

  test.each([
    ["bigint", "bigserial"],
    ["int", "serial"],
    ["integer", "int4"],
    ["INT", "integer"],
    ["varchar(20)", "character varying(30)"],
    ["numeric(10, 2)", "decimal"],
    ["timestamptz", "timestamp with time zone"],
    ["bool", "boolean"],
    ["double precision", "float8"],
  ])("%s and %s are one type", (own, target) => {
    expect(ofRule("foreign-key-types", `CREATE TABLE b (id ${target} PRIMARY KEY);\nCREATE TABLE a (b_id ${own} REFERENCES b (id));`)).toEqual([]);
  });

  test("a missing column is the other rule's finding", () => {
    expect(ofRule("foreign-key-types", "CREATE TABLE b (id int);\nCREATE TABLE a (b_id text REFERENCES b (nope));")).toEqual([]);
  });

  test("an added foreign key is checked too", () => {
    expect(ofRule("foreign-key-types", "CREATE TABLE b (id int PRIMARY KEY);\nCREATE TABLE a (b_id text);\nALTER TABLE a ADD CONSTRAINT f FOREIGN KEY (b_id) REFERENCES b (id);")).toEqual([["foreign-key-types", "warning", "b_id", "b_id is text, and b.id is int"]]);
  });
});

describe("duplicate-name", () => {
  test("a second table, at its name", () => {
    expect(ofRule("duplicate-name", "CREATE TABLE a (id int);\nCREATE TABLE A (id int);")).toEqual([["duplicate-name", "error", "A", "A is already a table"]]);
  });

  test("a second column in a table", () => {
    expect(ofRule("duplicate-name", "CREATE TABLE a (id int, ID text);")).toEqual([["duplicate-name", "error", "ID", "a already has a column id"]]);
  });

  test("a second constraint name in a table, added later or not", () => {
    expect(ofRule("duplicate-name", "CREATE TABLE a (x int, CONSTRAINT c UNIQUE (x), CONSTRAINT c CHECK (x > 0));")).toEqual([["duplicate-name", "error", "c", "a already has a constraint c"]]);
    expect(ofRule("duplicate-name", "CREATE TABLE a (x int, CONSTRAINT c UNIQUE (x));\nALTER TABLE a ADD CONSTRAINT c CHECK (x > 0);")).toEqual([["duplicate-name", "error", "c", "a already has a constraint c"]]);
  });

  test("two tables may each use one constraint name", () => {
    expect(ofRule("duplicate-name", "CREATE TABLE a (x int, CONSTRAINT c UNIQUE (x));\nCREATE TABLE b (x int, CONSTRAINT c UNIQUE (x));")).toEqual([]);
  });

  test("a second index, and an index named as a table", () => {
    expect(ofRule("duplicate-name", "CREATE TABLE t (a int);\nCREATE INDEX i ON t (a);\nCREATE INDEX I ON t (a);")).toEqual([["duplicate-name", "error", "I", "I is already an index"]]);
    expect(ofRule("duplicate-name", "CREATE TABLE t (a int);\nCREATE INDEX t ON t (a);")).toEqual([["duplicate-name", "error", "t", "t is already a table"]]);
  });

  test("a second enum, and an enum named as a table", () => {
    expect(ofRule("duplicate-name", "CREATE TYPE m AS ENUM ('a');\nCREATE TYPE M AS ENUM ('b');")).toEqual([["duplicate-name", "error", "M", "M is already a type"]]);
    expect(ofRule("duplicate-name", "CREATE TABLE t (a int);\nCREATE TYPE t AS ENUM ('b');")).toEqual([["duplicate-name", "error", "t", "t is already a table"]]);
  });

  test("an index and a type may share a name", () => {
    expect(ofRule("duplicate-name", "CREATE TYPE x AS ENUM ('a');\nCREATE TABLE t (a int);\nCREATE INDEX x ON t (a);")).toEqual([]);
  });

  test("the same name in two schemas is no clash", () => {
    expect(ofRule("duplicate-name", "CREATE TABLE a.t (id int);\nCREATE TABLE b.t (id int);")).toEqual([]);
  });

  test("an index belongs to its table's schema", () => {
    const tables = "CREATE TABLE a.t (x int);\nCREATE TABLE b.t (x int);\n";
    expect(ofRule("duplicate-name", `${tables}CREATE INDEX i ON a.t (x);\nCREATE INDEX i ON b.t (x);`)).toEqual([]);
    expect(ofRule("duplicate-name", `${tables}CREATE INDEX i ON a.t (x);\nCREATE INDEX i ON a.t (x);`)).toEqual([["duplicate-name", "error", "i", "i is already an index"]]);
  });

  test("quoted names differ by case", () => {
    expect(ofRule("duplicate-name", 'CREATE TABLE "T" (id int);\nCREATE TABLE t (id int);')).toEqual([]);
  });
});

describe("long-name", () => {
  const sixtyFour = "a".repeat(64);
  const sixtyThree = "a".repeat(63);
  const title = "This name is 64 bytes, and PostgreSQL 17 keeps 63";

  test("a table, column, index, constraint or type past the limit", () => {
    expect(ofRule("long-name", `CREATE TABLE ${sixtyFour} (id int);`)).toEqual([["long-name", "warning", sixtyFour, title]]);
    expect(ofRule("long-name", `CREATE TABLE t (${sixtyFour} int);`)).toEqual([["long-name", "warning", sixtyFour, title]]);
    expect(ofRule("long-name", `CREATE TABLE t (a int);\nCREATE INDEX ${sixtyFour} ON t (a);`)).toEqual([["long-name", "warning", sixtyFour, title]]);
    expect(ofRule("long-name", `CREATE TABLE t (a int, CONSTRAINT ${sixtyFour} UNIQUE (a));`)).toEqual([["long-name", "warning", sixtyFour, title]]);
    expect(ofRule("long-name", `CREATE TYPE ${sixtyFour} AS ENUM ('a');`)).toEqual([["long-name", "warning", sixtyFour, title]]);
  });

  test("63 bytes is fine", () => {
    expect(ofRule("long-name", `CREATE TABLE ${sixtyThree} (id int);`)).toEqual([]);
  });

  test("the limit counts bytes, not characters", () => {
    const name = "é".repeat(32);
    expect(ofRule("long-name", `CREATE TABLE ${name} (id int);`)).toEqual([["long-name", "warning", name, title]]);
  });

  test("the widest characters at the shortcut's edge are still counted right", () => {
    expect(ofRule("long-name", `CREATE TABLE ${"日".repeat(21)} (id int);`)).toEqual([]);
    const name = "日".repeat(22);
    expect(ofRule("long-name", `CREATE TABLE ${name} (id int);`)).toEqual([["long-name", "warning", name, "This name is 66 bytes, and PostgreSQL 17 keeps 63"]]);
  });

  test("each part of a qualified name has its own limit", () => {
    expect(ofRule("long-name", `CREATE TABLE ${"s".repeat(40)}.${"t".repeat(40)} (id int);`)).toEqual([]);
  });
});

describe("unknown-type", () => {
  test("a type the dialect lacks", () => {
    expect(ofRule("unknown-type", "CREATE TABLE t (a strng);")).toEqual([["unknown-type", "warning", "strng", "PostgreSQL 17 has no type strng"]]);
  });

  test("every use of one unknown type is marked, not only the first", () => {
    expect(ofRule("unknown-type", "CREATE TABLE t (a strng, b strng);").length).toBe(2);
  });

  test("the span covers the type as written", () => {
    expect(ofRule("unknown-type", "CREATE TABLE t (a strng(10)[]);")).toEqual([["unknown-type", "warning", "strng(10)[]", "PostgreSQL 17 has no type strng[]"]]);
  });

  test("an enum in the note counts, before or after, in any case", () => {
    expect(ofRule("unknown-type", "CREATE TABLE t (a Mood);\nCREATE TYPE mood AS ENUM ('x');")).toEqual([]);
    expect(ofRule("unknown-type", "CREATE TYPE mood AS ENUM ('x');\nCREATE TABLE t (a mood[]);")).toEqual([]);
  });

  test("a domain or type Margin keeps as written counts", () => {
    expect(ofRule("unknown-type", "CREATE DOMAIN email AS text;\nCREATE TABLE t (a email);")).toEqual([]);
    expect(ofRule("unknown-type", "CREATE TYPE pair AS (x int, y int);\nCREATE TABLE t (a pair);")).toEqual([]);
  });

  test("a table's own row type counts", () => {
    expect(ofRule("unknown-type", "CREATE TABLE p (id int);\nCREATE TABLE t (a p);")).toEqual([]);
  });

  test("a note with an extension may hold any type", () => {
    expect(ofRule("unknown-type", "CREATE EXTENSION citext;\nCREATE TABLE t (a citext);")).toEqual([]);
  });

  test("a type in another schema is not checked", () => {
    expect(ofRule("unknown-type", "CREATE TABLE t (a public.my_type);")).toEqual([]);
  });
});

describe("newer-feature", () => {
  test("NULLS NOT DISTINCT on a constraint before PostgreSQL 15", () => {
    expect(ofRule("newer-feature", "CREATE TABLE t (a int, UNIQUE NULLS NOT DISTINCT (a));", "postgresql 14")).toEqual([["newer-feature", "error", "NULLS NOT DISTINCT", "NULLS NOT DISTINCT came in PostgreSQL 15, and this note is PostgreSQL 14"]]);
  });

  test("on a column and on an index", () => {
    expect(ofRule("newer-feature", "CREATE TABLE t (a int UNIQUE NULLS NOT DISTINCT);", "postgresql 13")).toEqual([["newer-feature", "error", "NULLS NOT DISTINCT", "NULLS NOT DISTINCT came in PostgreSQL 15, and this note is PostgreSQL 13"]]);
    expect(ofRule("newer-feature", "CREATE TABLE t (a int);\nCREATE UNIQUE INDEX i ON t (a) NULLS NOT DISTINCT;", "postgresql 14")).toEqual([["newer-feature", "error", "NULLS NOT DISTINCT", "NULLS NOT DISTINCT came in PostgreSQL 15, and this note is PostgreSQL 14"]]);
  });

  test("at PostgreSQL 15 it is fine", () => {
    expect(ofRule("newer-feature", "CREATE TABLE t (a int, UNIQUE NULLS NOT DISTINCT (a));", "postgresql 15")).toEqual([]);
  });

  test("a multirange type before PostgreSQL 14, which is not an unknown type", () => {
    const sql = "CREATE TABLE t (a int4multirange);";
    expect(ofRule("newer-feature", sql, "postgresql 13")).toEqual([["newer-feature", "error", "int4multirange", "int4multirange came in PostgreSQL 14, and this note is PostgreSQL 13"]]);
    expect(ofRule("unknown-type", sql, "postgresql 13")).toEqual([]);
    expect(ofRule("newer-feature", sql, "postgresql 14")).toEqual([]);
  });

  test("every use of one newer type is marked, not only the first", () => {
    expect(ofRule("newer-feature", "CREATE TABLE t (a int4multirange, b int4multirange);", "postgresql 13").length).toBe(2);
  });

  test("column compression before PostgreSQL 14", () => {
    expect(ofRule("newer-feature", "CREATE TABLE t (a text COMPRESSION lz4);", "postgresql 13")).toEqual([["newer-feature", "error", "a text COMPRESSION lz4", "COMPRESSION came in PostgreSQL 14, and this note is PostgreSQL 13"]]);
    expect(ofRule("newer-feature", "CREATE TABLE t (a text COMPRESSION lz4);", "postgresql 14")).toEqual([]);
  });
});

describe("ALTER TABLE", () => {
  test("an added column counts, with or without the word COLUMN", () => {
    expect(rows("CREATE TABLE t (id int);\nALTER TABLE t ADD COLUMN owner_id int;\nCREATE INDEX i ON t (owner_id);")).toEqual([]);
    expect(rows("CREATE TABLE t (id int);\nALTER TABLE t ADD owner_id int;\nCREATE INDEX i ON t (owner_id);")).toEqual([]);
    expect(rows("CREATE TABLE t (id int);\nALTER TABLE t ADD COLUMN IF NOT EXISTS owner_id int;\nCREATE INDEX i ON t (owner_id);")).toEqual([]);
  });

  test("one ALTER can do several things", () => {
    expect(rows("CREATE TABLE t (id int);\nALTER TABLE t ADD COLUMN a int, ADD COLUMN b int, ADD CONSTRAINT c UNIQUE (a, b);")).toEqual([]);
    // An ALTER left unread is quiet too, so only a finding in its second action proves Margin read it.
    expect(ofRule("unknown-type", "CREATE TABLE t (id int);\nALTER TABLE t ADD COLUMN a int, ADD COLUMN b strng;")).toEqual([["unknown-type", "warning", "strng", "PostgreSQL 17 has no type strng"]]);
  });

  test("a key added with no name counts", () => {
    expect(rows("CREATE TABLE a (id int);\nALTER TABLE a ADD PRIMARY KEY (id);\nCREATE TABLE b (a_id int REFERENCES a);")).toEqual([]);
  });

  test("an unnamed foreign key is checked like a named one", () => {
    expect(ofRule("missing-table", "CREATE TABLE t (id int);\nALTER TABLE t ADD FOREIGN KEY (id) REFERENCES gone (id);")).toEqual([["missing-table", "warning", "gone", "No table named gone"]]);
  });

  test("an added column is checked like any other", () => {
    expect(ofRule("unknown-type", "CREATE TABLE t (id int);\nALTER TABLE t ADD COLUMN a strng;")).toEqual([["unknown-type", "warning", "strng", "PostgreSQL 17 has no type strng"]]);
    expect(ofRule("missing-table", "CREATE TABLE t (id int);\nALTER TABLE t ADD COLUMN a int REFERENCES gone (id);")).toEqual([["missing-table", "warning", "gone", "No table named gone"]]);
    expect(ofRule("long-name", `CREATE TABLE t (id int);\nALTER TABLE t ADD COLUMN ${"a".repeat(64)} int;`).length).toBe(1);
  });

  test("an ALTER Margin keeps as written leaves that table's columns unchecked", () => {
    expect(ofRule("missing-column", "CREATE TABLE t (a int);\nALTER TABLE t RENAME COLUMN a TO b;\nCREATE INDEX i ON t (b);")).toEqual([]);
    expect(ofRule("missing-column", "CREATE TABLE t (a int);\nALTER TABLE ONLY t ALTER COLUMN a SET NOT NULL;\nCREATE INDEX i ON t (b);")).toEqual([]);
    expect(ofRule("missing-column", "CREATE TABLE a (id int);\nALTER TABLE a DROP COLUMN id;\nCREATE TABLE b (a_id int REFERENCES a);")).toEqual([]);
  });

  test("it leaves other tables checked", () => {
    expect(ofRule("missing-column", "CREATE TABLE t (a int);\nCREATE TABLE u (a int);\nALTER TABLE t RENAME COLUMN a TO b;\nCREATE INDEX i ON u (b);")).toEqual([["missing-column", "error", "b", "u has no column b"]]);
  });

  test("a table renamed by an ALTER Margin keeps counts under its new name", () => {
    expect(ofRule("missing-table", "CREATE TABLE t (a int);\nALTER TABLE t RENAME TO u;\nCREATE INDEX i ON u (a);")).toEqual([]);
  });
});

describe("names that can come back", () => {
  test("IF NOT EXISTS makes a second table or index a no-op", () => {
    expect(ofRule("duplicate-name", "CREATE TABLE IF NOT EXISTS t (a int, CONSTRAINT c UNIQUE (a));\nCREATE TABLE IF NOT EXISTS t (a int, CONSTRAINT c UNIQUE (a));")).toEqual([]);
    expect(ofRule("duplicate-name", "CREATE TABLE t (a int);\nCREATE INDEX IF NOT EXISTS i ON t (a);\nCREATE INDEX IF NOT EXISTS i ON t (a);")).toEqual([]);
  });

  test("a plain CREATE after one with IF NOT EXISTS is still refused", () => {
    expect(ofRule("duplicate-name", "CREATE TABLE IF NOT EXISTS t (a int);\nCREATE TABLE t (a int);")).toEqual([["duplicate-name", "error", "t", "t is already a table"]]);
  });

  test("a drop frees a name", () => {
    expect(ofRule("duplicate-name", "CREATE TABLE t (a int);\nDROP TABLE t;\nCREATE TABLE t (a int);")).toEqual([]);
    expect(ofRule("duplicate-name", "CREATE TABLE u (a int);\nCREATE TABLE t (a int);\nDROP TABLE IF EXISTS u, public.t CASCADE;\nCREATE TABLE t (a int);\nCREATE TABLE u (a int);")).toEqual([]);
    expect(ofRule("duplicate-name", "CREATE TABLE t (a int);\nCREATE INDEX i ON t (a);\nDROP INDEX i;\nCREATE INDEX i ON t (a);")).toEqual([]);
    expect(ofRule("duplicate-name", "CREATE TYPE m AS ENUM ('a');\nDROP TYPE m;\nCREATE TYPE m AS ENUM ('b');")).toEqual([]);
  });

  test("a table made again starts its constraint names afresh", () => {
    expect(ofRule("duplicate-name", "CREATE TABLE t (a int, CONSTRAINT c UNIQUE (a));\nDROP TABLE t;\nCREATE TABLE t (a int, CONSTRAINT c UNIQUE (a));")).toEqual([]);
  });

  test("the table made again is the one the note means", () => {
    expect(ofRule("missing-column", "CREATE TABLE t (a int);\nDROP TABLE t;\nCREATE TABLE t (b int);\nCREATE INDEX i ON t (b);")).toEqual([]);
    expect(ofRule("missing-column", "CREATE TABLE t (a int);\nDROP TABLE t;\nCREATE TABLE t (b int);\nCREATE INDEX i ON t (a);")).toEqual([["missing-column", "error", "a", "t has no column a"]]);
  });

  test("a drop of another name frees nothing", () => {
    expect(ofRule("duplicate-name", "CREATE TABLE t (a int);\nDROP TABLE u;\nCREATE TABLE t (a int);")).toEqual([["duplicate-name", "error", "t", "t is already a table"]]);
  });
});

describe("what the note cannot settle", () => {
  test("a column named exclude is a column", () => {
    expect(rows("CREATE TABLE t (id int, exclude boolean);\nCREATE INDEX i ON t (exclude);")).toEqual([]);
  });

  test("an EXCLUDE constraint is still one", () => {
    expect(rows("CREATE TABLE t (r tstzrange, EXCLUDE (r WITH &&));\nCREATE TABLE u (r tstzrange, EXCLUDE USING gist (r WITH &&));")).toEqual([]);
  });

  test.each(["bpchar", "regnamespace", "regrole", "regconfig", "regdictionary", "regoper", "regoperator", "regprocedure", "regcollation", "xid", "xid8", "cid", "tid", "int2vector", "oidvector", "pg_node_tree", "refcursor"])("%s is a built-in type", (type) => {
    expect(ofRule("unknown-type", `CREATE TABLE t (a ${type});`)).toEqual([]);
  });

  test("a table in a schema the note never touches is out of its hands", () => {
    expect(ofRule("missing-table", "CREATE TABLE posts (u uuid REFERENCES auth.users (id));")).toEqual([]);
  });

  test("a table missing from a schema the note does use is still a finding", () => {
    expect(ofRule("missing-table", "CREATE TABLE app.posts (u int REFERENCES app.users (id));")).toEqual([["missing-table", "warning", "app.users", "No table named app.users"]]);
  });

  test("a schema the note creates counts as used", () => {
    expect(ofRule("missing-table", "CREATE SCHEMA app;\nCREATE TABLE posts (u int REFERENCES app.users (id));")).toEqual([["missing-table", "warning", "app.users", "No table named app.users"]]);
  });

  test("a search path lets a bare name find a table in another schema", () => {
    expect(ofRule("missing-table", "SET search_path = app;\nCREATE TABLE app.users (id int);\nCREATE TABLE app.posts (u int REFERENCES users (id));")).toEqual([]);
  });

  test("without a search path a bare name stays a finding", () => {
    expect(ofRule("missing-table", "CREATE TABLE app.users (id int);\nCREATE TABLE app.posts (u int REFERENCES users (id));")).toEqual([["missing-table", "warning", "users", "No table named users"]]);
  });
});

describe("foreign key type families", () => {
  test.each([
    ["varchar", "text"],
    ["text", "character varying(30)"],
    ["char(4)", "text"],
    ["bpchar", "varchar"],
    ["public.mood", "mood"],
    ["pg_catalog.int4", "integer"],
  ])("%s and %s need no cast", (own, target) => {
    expect(ofRule("foreign-key-types", `CREATE TABLE b (id ${target} PRIMARY KEY);\nCREATE TABLE a (b_id ${own} REFERENCES b (id));`)).toEqual([]);
  });

  test("text and a number still differ", () => {
    expect(ofRule("foreign-key-types", "CREATE TABLE b (id int PRIMARY KEY);\nCREATE TABLE a (b_id varchar REFERENCES b (id));").length).toBe(1);
  });
});
