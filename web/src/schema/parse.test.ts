import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { sqlBlocks } from "./blocks";
import { defaultDialect } from "./dialects";
import { expected } from "./fixtures/expected";
import { lex } from "./lexer";
import type { Statement } from "./model";
import { parseSchema, parseStatements } from "./parse";
import { describeModel } from "./summary";

const folder = join(import.meta.dirname, "fixtures");
const fixtures = readdirSync(folder).filter((name) => name.endsWith(".sql")).sort().map((name) => ({ name: name.replace(".sql", ""), sql: readFileSync(join(folder, name), "utf8") }));
const wrap = (sql: string): string => `\`\`\`sql\n${sql}\n\`\`\`\n`;
const model = (sql: string) => parseSchema(wrap(sql), defaultDialect);
const lines = (sql: string): string[] => describeModel(model(sql));
const only = (sql: string): Statement => {
  const [first, ...rest] = model(sql).statements.filter(({ kind }) => kind !== "remark");
  if (!first || rest.length > 0) throw new Error(`expected one statement in ${sql}`);
  return first;
};

/** Every non-blank byte of a block sits in exactly one statement's span. */
function expectCovered(note: string): void {
  const statements = parseSchema(note, defaultDialect).statements;
  let at = -1;
  for (const { span } of statements) {
    expect(span.from).toBeGreaterThanOrEqual(at);
    expect(span.to).toBeGreaterThan(span.from);
    at = span.to;
  }
  for (const { from, to } of sqlBlocks(note)) {
    for (let index = from; index < to; index += 1) {
      if (/\s/.test(note[index] ?? "")) continue;
      expect(statements.some(({ span }) => span.from <= index && index < span.to), `byte ${index} of ${JSON.stringify(note.slice(from, to))}`).toBe(true);
    }
  }
}

/** The same seeded numbers on every run, so a failure can be run again. */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

describe("fixtures", () => {
  test("there is one expected model for each fixture", () => {
    expect(Object.keys(expected).sort()).toEqual(fixtures.map(({ name }) => name));
    expect(fixtures.length).toBeGreaterThanOrEqual(30);
  });

  test.each(fixtures)("$name reads as its expected model", ({ name, sql }) => {
    expect(lines(sql)).toEqual(expected[name]);
  });

  test.each(fixtures)("$name matches the counts in its first line", ({ sql }) => {
    const [, total, subset] = /statements: (\d+), in the subset: (\d+)/.exec(sql) ?? [];
    const found = model(sql).statements.filter(({ kind }) => kind !== "remark");
    expect(found.length).toBe(Number(total));
    expect(found.filter(({ kind }) => kind !== "unknown").length).toBe(Number(subset));
  });

  test.each(fixtures)("$name keeps every byte", ({ sql }) => {
    expectCovered(wrap(sql));
  });
});

describe("no byte is ever dropped", () => {
  const scraps = ["(", ")", ",", ";", "'", '"', "$$", "--", "/*", "*/", "[", "]", "CREATE TABLE", " NOT ", "NULL", "GENERATED", "DEFAULT", "\n", "é", "x"];

  test("a broken fixture still parses, ends, and covers every byte", () => {
    const next = numbers(20);
    for (let round = 0; round < 600; round += 1) {
      const sql = fixtures[Math.floor(next() * fixtures.length)]?.sql ?? "";
      let broken = sql;
      for (let cut = 0; cut < 1 + Math.floor(next() * 4); cut += 1) {
        const at = Math.floor(next() * broken.length);
        const scrap = scraps[Math.floor(next() * scraps.length)] ?? "";
        broken = next() < 0.5 ? broken.slice(0, at) + scrap + broken.slice(at) : broken.slice(0, at) + broken.slice(at + 1 + Math.floor(next() * 6));
      }
      expectCovered(`\`\`\`sql\n${broken.replaceAll("```", "")}\n\`\`\`\n`);
    }
  });

  test.each(["CONSTRAINT", "NOT", "NULL", "DEFAULT", "PRIMARY", "UNIQUE", "CHECK", "REFERENCES", "GENERATED", "COLLATE", "DEFERRABLE", "INITIALLY"])("%s alone in a column ends", (word) => {
    const statements = parseStatements(`CREATE TABLE t (a int ${word});`);
    expect(statements).toHaveLength(1);
  });

  test("comments between statements are kept as remarks", () => {
    const note = wrap("-- first\nCREATE TABLE a (id int);\n/* between */\nCREATE TABLE b (id int); -- after\n-- last\n");
    expect(parseSchema(note, defaultDialect).statements.filter(({ kind }) => kind === "remark").map(({ span }) => note.slice(span.from, span.to))).toEqual(["-- first", "/* between */", "-- after\n-- last"]);
  });

  test("a lone semicolon joins the remarks", () => {
    expect(lines(";;\nCREATE TABLE a (id int);;")).toEqual(["table a [id int]"]);
    expectCovered(wrap(";;\nCREATE TABLE a (id int);;"));
  });

  test("a block of only comments is one remark", () => {
    expect(model("-- nothing yet\n").statements.map(({ kind }) => kind)).toEqual(["remark"]);
  });
});

describe("one note, one schema", () => {
  const note = "---\nsql: postgresql 15\n---\n# Orders\n\nProse with CREATE TABLE fake (id int);\n\n```sql\nCREATE TABLE users (id bigint PRIMARY KEY);\n```\n\nMore prose.\n\n```sql\nCREATE TABLE orders (user_id bigint REFERENCES users (id));\n```\n";

  test("every block joins one model, in note order", () => {
    expect(describeModel(parseSchema(note, defaultDialect))).toEqual(["table users [id bigint not null; pk(id)]", "table orders [user_id bigint; fk(user_id) -> users(id)]"]);
  });

  test("spans are note offsets", () => {
    const { tables } = parseSchema(note, defaultDialect);
    const orders = [...tables.values()].find(({ name }) => name === "orders");
    if (!orders) throw new Error("no orders table");
    expect(note.slice(orders.span.from, orders.span.to)).toBe("CREATE TABLE orders (user_id bigint REFERENCES users (id));");
    expect(note.slice(orders.nameSpan.from, orders.nameSpan.to)).toBe("orders");
    const column = orders.columns[0];
    if (!column) throw new Error("no column");
    expect(note.slice(column.span.from, column.span.to)).toBe("user_id bigint REFERENCES users (id)");
    expect(note.slice(column.typeSpan.from, column.typeSpan.to)).toBe("bigint");
    const key = orders.constraints[0];
    if (key?.kind !== "foreignKey") throw new Error("no foreign key");
    expect(note.slice(key.span.from, key.span.to)).toBe("REFERENCES users (id)");
    expect(note.slice(key.table.span.from, key.table.span.to)).toBe("users");
  });

  test("a constraint added later joins its table, wherever it sits", () => {
    const { tables } = model("ALTER TABLE t ADD CONSTRAINT one UNIQUE (a);\nCREATE TABLE t (a int);\nALTER TABLE T ADD CONSTRAINT two CHECK (a > 0);\n");
    expect([...tables.values()][0]?.constraints.map(({ name }) => name?.name)).toEqual(["one", "two"]);
  });

  test("the first of two tables with one name stands for it", () => {
    const { tables } = model("CREATE TABLE t (a int);\nCREATE TABLE T (b int);\n");
    expect(tables.size).toBe(1);
    expect([...tables.values()][0]?.columns.map(({ name }) => name)).toEqual(["a"]);
  });
});

describe("names", () => {
  const key = (sql: string): string | undefined => [...model(sql).tables.keys()][0];

  test("an unquoted name folds to lower case", () => {
    expect(key("CREATE TABLE Users (id int);")).toBe("users");
  });

  test("a quoted name stays as written, with a doubled quote undone", () => {
    expect(key('CREATE TABLE "Users" (id int);')).toBe("Users");
    expect(key('CREATE TABLE "a""b" (id int);')).toBe('a"b');
  });

  test("the public schema is the default, and any other stays", () => {
    expect(key("CREATE TABLE public.users (id int);")).toBe("users");
    expect(key("CREATE TABLE PUBLIC.Users (id int);")).toBe("users");
    expect(key("CREATE TABLE billing.Users (id int);")).toBe("billing.users");
  });

  test("a table named public keeps its name", () => {
    expect(key("CREATE TABLE public (id int);")).toBe("public");
  });
});

describe("columns", () => {
  const table = (sql: string) => {
    const one = only(sql);
    if (one.kind !== "table") throw new Error(`no table in ${sql}`);
    return one.table;
  };

  test("GENERATED BY DEFAULT is no default", () => {
    const column = table("CREATE TABLE t (id int GENERATED BY DEFAULT AS IDENTITY (START WITH 100) NOT NULL);").columns[0];
    expect(column?.default).toBeUndefined();
    expect(column?.generated).toBe("GENERATED BY DEFAULT AS IDENTITY (START WITH 100)");
    expect(column?.notNull).toBe(true);
  });

  test("a default stops at the next clause, and keeps what it holds as written", () => {
    expect(table("CREATE TABLE t (a text[] DEFAULT ARRAY['x', 'y']::text[] NOT NULL, b int);").columns.map(({ name, default: fallback }) => [name, fallback])).toEqual([["a", "ARRAY['x', 'y']::text[]"], ["b", undefined]]);
  });

  test("a clause Margin does not read stays with its column", () => {
    expect(table("CREATE TABLE t (a text COMPRESSION lz4 NOT NULL);").columns[0]).toMatchObject({ extra: "COMPRESSION lz4", notNull: true });
  });

  test("EXCLUDE is a constraint before USING or a paren, and a column otherwise", () => {
    expect(lines("CREATE TABLE t (r tstzrange, EXCLUDE (r WITH &&));")).toEqual(["table t [r tstzrange; exclude (r WITH &&)]"]);
    expect(lines("CREATE TABLE t (r tstzrange, EXCLUDE USING gist (r WITH &&));")).toEqual(["table t [r tstzrange; exclude USING gist (r WITH &&)]"]);
    expect(lines("CREATE TABLE t (r int, exclude boolean);")).toEqual(["table t [r int; exclude boolean]"]);
  });

  test("a phrase that goes wrong on its last word is not that phrase", () => {
    expect(table("CREATE TABLE t (a timestamp WITH TIME x);").columns[0]).toMatchObject({ type: "timestamp", extra: "WITH TIME x" });
  });

  test("a primary key means not null", () => {
    expect(table("CREATE TABLE t (a int PRIMARY KEY);").columns[0]?.notNull).toBe(true);
  });

  test("a named column constraint keeps its name", () => {
    expect(table("CREATE TABLE t (a int CONSTRAINT t_a UNIQUE);").constraints[0]?.name?.name).toBe("t_a");
  });
});

describe("indexes", () => {
  const index = (sql: string) => {
    const one = only(sql);
    if (one.kind !== "index") throw new Error(`no index in ${sql}`);
    return one.index;
  };

  test("a comma inside an expression stays in that part", () => {
    expect(index("CREATE INDEX i ON t (to_tsvector('english', body), a);").parts.map(({ text }) => text)).toEqual(["to_tsvector('english', body)", "a"]);
  });

  test("a plain name, with or without an order, names a column", () => {
    expect(index('CREATE INDEX i ON t (a, "B" DESC, lower(c));').parts.map(({ column }) => column?.key)).toEqual(["a", "B", undefined]);
  });

  test("an index with more than Margin reads stays as written", () => {
    expect(only("CREATE INDEX i ON t (a) SOMETHING ELSE;")).toMatchObject({ kind: "unknown", reason: "More after the index than Margin reads." });
  });
});

describe("strings", () => {
  test("enum values come back unquoted", () => {
    expect(only("CREATE TYPE t AS ENUM ('a''b', 'c,d');")).toMatchObject({ kind: "enum", values: ["a'b", "c,d"] });
  });

  test("a comment's text comes back by its quoting", () => {
    expect(only("COMMENT ON TABLE t IS 'it''s';")).toMatchObject({ text: "it's" });
    expect(only("COMMENT ON TABLE t IS E'one\\'s';")).toMatchObject({ text: "one's" });
    expect(only("COMMENT ON TABLE t IS $x$ a $$ b $x$;")).toMatchObject({ text: " a $$ b " });
  });

  test("an unclosed string says so and keeps the rest", () => {
    expect(only("COMMENT ON TABLE t IS 'never closes;\nCREATE TABLE u (id int);\n")).toMatchObject({ kind: "unknown", reason: "A string or name is never closed." });
  });
});

describe("lex", () => {
  const kinds = (sql: string): string[] => lex(sql).map(({ kind, text }) => `${kind}:${text}`);

  test("reads each kind of token", () => {
    expect(kinds(`a "B c" 'd' 1.5e3 :: ( $$e$$ E'f' U&'g'`)).toEqual(["word:a", "quoted:B c", "string:'d'", "number:1.5e3", "punct:::", "punct:(", "string:$$e$$", "string:E'f'", "string:U&'g'"]);
  });

  test("a backslash escapes only in an E string", () => {
    expect(kinds(String.raw`'a\' 'b'`)).toEqual([String.raw`string:'a\'`, "string:'b'"]);
    expect(kinds(String.raw`E'a\'b'`)).toEqual([String.raw`string:E'a\'b'`]);
  });

  test("block comments nest and line comments end at the line", () => {
    expect(kinds("a /* b /* c */ d */ e -- f\ng")).toEqual(["word:a", "word:e", "word:g"]);
  });

  test("a dollar sign that opens no tag is punctuation", () => {
    expect(kinds("$1")).toEqual(["punct:$", "number:1"]);
  });

  test("offsets point into the source, from where it starts", () => {
    const source = "xx ab cd yy";
    expect(lex(source, 3, 8).map(({ text, from, to }) => [text, from, to])).toEqual([["ab", 3, 5], ["cd", 6, 8]]);
  });

  test("a quote at the end it was given closes, whatever follows", () => {
    expect(lex("'a''b", 0, 3)).toEqual([{ kind: "string", text: "'a'", from: 0, to: 3, open: false }]);
  });

  test("a string stops at the end it was given", () => {
    expect(lex("'abc' more", 0, 3)).toEqual([{ kind: "string", text: "'ab", from: 0, to: 3, open: true }]);
  });
});

describe("sqlBlocks", () => {
  const texts = (note: string): string[] => sqlBlocks(note).map(({ from, to }) => note.slice(from, to));

  test("finds a sql fence, in any case and with more after the word", () => {
    expect(texts("```sql\na\n```\n```SQL title=x\nb\n```\n")).toEqual(["a\n", "b\n"]);
  });

  test("leaves other languages alone", () => {
    expect(texts("```js\na\n```\n```sqlite\nb\n```\n")).toEqual([]);
  });

  test("takes tildes, and a longer close", () => {
    expect(texts("~~~sql\na\n~~~~\n")).toEqual(["a\n"]);
  });

  test("only the marker that opened a fence closes it", () => {
    expect(texts("```sql\na\n~~~\nb\n```\n")).toEqual(["a\n~~~\nb\n"]);
  });

  test("a close indented four spaces does not close", () => {
    expect(texts("```sql\na\n    ```\nb\n```\n")).toEqual(["a\n    ```\nb\n"]);
  });

  test("a shorter fence inside does not close it", () => {
    expect(texts("````sql\n```\na\n````\n")).toEqual(["```\na\n"]);
  });

  test("a sql fence shown inside another fence stays text", () => {
    expect(texts("````md\n```sql\na\n```\n````\n")).toEqual([]);
  });

  test("reads a note with CRLF line endings", () => {
    expect(texts("```sql\r\na\r\n```\r\n")).toEqual(["a\r\n"]);
  });

  test("an unclosed fence runs to the end of the note", () => {
    expect(texts("```sql\na\nb")).toEqual(["a\nb"]);
  });

  test("a fence indented four spaces is no fence", () => {
    expect(texts("    ```sql\n    a\n    ```\n")).toEqual([]);
  });

  test("a fence in front matter is no fence", () => {
    expect(texts("---\ntext: |\n  ```sql\n---\nbody\n")).toEqual([]);
  });

  test("inline code that looks like a fence opens nothing", () => {
    expect(texts("``` sql ` x\n```sql\na\n```\n")).toEqual(["a\n"]);
  });
});
