import { expect, test } from "vitest";
import { schemaCompletion } from "./complete";
import { defaultDialect } from "./dialects";

const schema = `CREATE TABLE users (
  id uuid PRIMARY KEY,
  email text NOT NULL
);
CREATE TABLE teams (
  id bigint,
  slug text,
  PRIMARY KEY (id, slug)
);
CREATE TABLE logs (line text);
CREATE TYPE mood AS ENUM ('sad', 'ok');
`;

/** What the list offers at `§` in a sql block under the schema above: the text it would replace, and its options. */
function at(sql: string, dialect = "postgresql 16", before = schema) {
  const note = `---\nsql: ${dialect}\n---\n\n\`\`\`sql\n${before}${sql}\n\`\`\`\n`;
  const pos = note.indexOf("§");
  if (pos < 0 || note.indexOf("§", pos + 1) >= 0) throw new Error(`one caret in ${JSON.stringify(sql)}`);
  const found = schemaCompletion(note.replace("§", ""), pos, defaultDialect);
  return found && { typed: note.slice(found.from, pos), labels: found.options.map(({ label }) => label), eager: found.eager, options: found.options };
}

const labels = (sql: string, dialect?: string, before?: string): readonly string[] | undefined => at(sql, dialect, before)?.labels;
const column = (text: string): string => `CREATE TABLE orders (\n  ${text}`;

test("after REFERENCES the note's tables are offered at once, each going in with its primary key", () => {
  expect(at(column("user_id uuid REFERENCES §"))).toEqual({
    typed: "",
    labels: ["users", "teams", "logs"],
    eager: true,
    options: [
      { label: "users", detail: "(id)", insert: "users (id)" },
      { label: "teams", detail: "(id, slug)", insert: "teams (id, slug)" },
      { label: "logs", detail: "no primary key" },
    ],
  });
  expect(at(column("user_id uuid REFERENCES u§"))).toMatchObject({ typed: "u", labels: ["users", "teams", "logs"], eager: true });
  expect(labels(column("user_id uuid,\n  FOREIGN KEY (user_id) references §"))).toEqual(["users", "teams", "logs"]);
});

test("inside the parentheses after the referenced table, its columns are offered with their types, less the ones already there", () => {
  expect(at(column("user_id uuid REFERENCES users (§"))).toEqual({ typed: "", labels: ["id", "email"], eager: true, options: [{ label: "id", detail: "uuid" }, { label: "email", detail: "text" }] });
  expect(at(column("a bigint, b text,\n  FOREIGN KEY (a, b) REFERENCES teams (id, s§"))).toMatchObject({ typed: "s", labels: ["slug"] });
  expect(labels(column("user_id uuid REFERENCES public.users (§"))).toEqual(["id", "email"]);
  expect(labels(column('user_id uuid REFERENCES "users" (§'))).toEqual(["id", "email"]);
  expect(at(column("user_id uuid REFERENCES nowhere (§"))).toBeNull();
  // After a column that is already there, a comma or the closing parenthesis comes, not another name.
  expect(at(column("user_id uuid REFERENCES users (id §"))).toBeNull();
});

test("after a column's name the dialect's types are offered, the note's enums first, once something is typed", () => {
  const found = at(column("id §"));
  expect(found).toMatchObject({ typed: "", eager: false });
  expect(found?.labels.slice(0, 5)).toEqual(["mood", "bigint", "bigserial", "bit", "bit varying"]);
  expect(found?.options[0]).toEqual({ label: "mood", detail: "enum" });
  expect(["uuid", "timestamptz", "double precision", "jsonb"].map((type) => found?.labels.includes(type))).toEqual([true, true, true, true]);
  expect(at(column("id uu§"))).toMatchObject({ typed: "uu", eager: false });
  expect(at("ALTER TABLE users ADD COLUMN age in§")).toMatchObject({ typed: "in" });
  expect(labels("ALTER TABLE users ADD COLUMN age in§")?.slice(0, 2)).toEqual(["mood", "bigint"]);
  expect(labels("ALTER TABLE users ADD age §")?.slice(0, 2)).toEqual(["mood", "bigint"]);
});

test("a type the note's version does not have yet is left out", () => {
  const multiranges = (dialect: string): number => (labels(column("id §"), dialect) ?? []).filter((type) => type.endsWith("multirange")).length;
  expect([multiranges("postgresql 13"), multiranges("postgresql 14"), multiranges("postgresql 16")]).toEqual([0, 6, 6]);
});

test("a type of several words is offered whole from its first word", () => {
  expect(at(column("total double §"))).toMatchObject({ typed: "double ", labels: ["double precision"] });
  expect(at(column("seen timestamp with§"))).toMatchObject({ typed: "timestamp with", labels: ["timestamp with time zone", "timestamp without time zone"] });
  expect(at(column("name character v§"))).toMatchObject({ typed: "character v", labels: ["character varying"] });
});

test("SQLite takes any word as a type, so the types offered are the ones the note already uses", () => {
  expect(labels("CREATE TABLE b (\n  z §", "sqlite", "CREATE TABLE a (x INTEGER, y TEXT, w integer);\n")).toEqual(["INTEGER", "TEXT"]);
});

test("after a column's type its options are offered, with the ones a later version brought left out of an earlier one", () => {
  const all = ["NOT NULL", "PRIMARY KEY", "UNIQUE", "REFERENCES", "DEFAULT", "CHECK", "GENERATED ALWAYS AS IDENTITY", "GENERATED BY DEFAULT AS IDENTITY", "NULL", "COLLATE", "COMPRESSION", "CONSTRAINT"];
  expect(at(column("id uuid §"))).toMatchObject({ typed: "", labels: all, eager: false });
  expect(at(column("id uuid no§"))).toMatchObject({ typed: "no", labels: all });
  expect(labels(column("id uuid §"), "postgresql 13")).toEqual(all.filter((option) => option !== "COMPRESSION"));
  expect(labels(column("price numeric(10, 2) §"))).toEqual(all);
});

test("an option the column already has is not offered again, and a type's longer forms lead the list", () => {
  expect(labels(column("id uuid NOT NULL UNIQUE §"))).toEqual(["NULLS NOT DISTINCT", "PRIMARY KEY", "REFERENCES", "DEFAULT", "CHECK", "GENERATED ALWAYS AS IDENTITY", "GENERATED BY DEFAULT AS IDENTITY", "CONSTRAINT"]);
  expect(labels(column("id uuid UNIQUE §"), "postgresql 14")?.[0]).toBe("NOT NULL");
  expect(labels(column("seen timestamp §"))?.slice(0, 3)).toEqual(["with time zone", "without time zone", "NOT NULL"]);
});

test("words that go together are finished: NOT, PRIMARY, GENERATED, ON and the actions of a foreign key", () => {
  expect(labels(column("id uuid NOT §"))).toEqual(["NULL", "DEFERRABLE"]);
  expect(labels(column("id uuid PRIMARY §"))).toEqual(["KEY"]);
  expect(labels(column("id bigint GENERATED §"))).toEqual(["ALWAYS AS IDENTITY", "BY DEFAULT AS IDENTITY"]);
  expect(labels(column("user_id uuid REFERENCES users (id) §"))?.slice(0, 5)).toEqual(["ON DELETE", "ON UPDATE", "DEFERRABLE", "INITIALLY DEFERRED", "NOT NULL"]);
  expect(labels(column("user_id uuid REFERENCES users (id) ON §"))).toEqual(["DELETE", "UPDATE"]);
  expect(at(column("user_id uuid REFERENCES users (id) ON DELETE §"))).toMatchObject({ labels: ["NO ACTION", "RESTRICT", "CASCADE", "SET NULL", "SET DEFAULT"], eager: true });
  expect(labels(column("user_id uuid REFERENCES users (id) ON DELETE CASCADE ON UPDATE s§"))).toEqual(["NO ACTION", "RESTRICT", "CASCADE", "SET NULL", "SET DEFAULT"]);
  expect(labels(column("a uuid,\n  FOREIGN KEY (a) REFERENCES users (id) §"))).toEqual(["ON DELETE", "ON UPDATE", "DEFERRABLE", "INITIALLY DEFERRED"]);
  // A default the column has is not offered again, and SET DEFAULT is no default of the column's own.
  expect(labels(column("n int DEFAULT 0 §"))?.includes("DEFAULT")).toBe(false);
  expect(labels(column("u uuid REFERENCES users (id) ON DELETE SET DEFAULT §"))?.includes("DEFAULT")).toBe(true);
  // What the foreign key already says is not offered again, and SET NULL is no NULL of the column's own.
  expect(labels(column("u uuid REFERENCES users (id) ON DELETE SET NULL §"))?.slice(0, 4)).toEqual(["ON UPDATE", "DEFERRABLE", "INITIALLY DEFERRED", "NOT NULL"]);
});

test("in a table constraint's parentheses the columns the statement has so far are offered", () => {
  expect(at(column("a uuid,\n  b text,\n  PRIMARY KEY (§"))).toMatchObject({ labels: ["a", "b"], eager: true });
  expect(labels(column("a uuid,\n  b text,\n  CONSTRAINT fk_orders_a FOREIGN KEY (b, §"))).toEqual(["a"]);
  expect(labels(column("a uuid,\n  b text,\n  UNIQUE (§"))).toEqual(["a", "b"]);
  // A table's UNIQUE takes NULLS NOT DISTINCT from version 15, as a column's does.
  expect(labels(column("a uuid,\n  UNIQUE §"))).toEqual(["NULLS NOT DISTINCT"]);
  expect(at(column("a uuid,\n  UNIQUE §"), "postgresql 14")).toBeNull();
});

test("an index is guided the same way: its table, its method, its columns and the options after them", () => {
  expect(at("CREATE INDEX idx_users_email ON §")).toEqual({ typed: "", labels: ["users", "teams", "logs"], eager: true, options: [{ label: "users" }, { label: "teams" }, { label: "logs" }] });
  expect(at("CREATE INDEX idx_users_email ON users USING §")).toMatchObject({ labels: ["btree", "hash", "gist", "spgist", "gin", "brin"], eager: true });
  expect(labels("CREATE INDEX idx_users_email ON users (§")).toEqual(["id", "email"]);
  expect(labels("CREATE INDEX idx_users_email ON users USING btree (id, §")).toEqual(["email"]);
  expect(labels("CREATE UNIQUE INDEX idx_users_email ON users (email) §")).toEqual(["INCLUDE", "NULLS NOT DISTINCT", "WITH", "TABLESPACE", "WHERE"]);
  expect(labels("CREATE UNIQUE INDEX idx_users_email ON users (email) §", "postgresql 14")).toEqual(["INCLUDE", "WITH", "TABLESPACE", "WHERE"]);
  expect(labels("CREATE UNIQUE INDEX idx_users_email ON users (email) INCLUDE (id) §")).toEqual(["NULLS NOT DISTINCT", "WITH", "TABLESPACE", "WHERE"]);
});

test("nothing is offered where a name is being made up, a value is expected, or the caret is in a comment, a string or a number", () => {
  const none = [
    column("§"),
    column("id uuid,\n  §"),
    column("id uuid DEFAULT §"),
    column("id uuid CHECK (§"),
    column("price numeric(§"),
    column("id uuid COLLATE §"),
    column("id uuid -- a note §"),
    column("note text DEFAULT 'REFERENCES §"),
    column("n int DEFAULT 12§"),
    "CREATE TABLE §",
    "CREATE INDEX §",
    "SELECT * FROM §",
    "SELECT * FROM a JOIN b USING §",
    "CREATE TABLE t (id int) ON §",
    "CREATE INDEX i ON users (email) WHERE email IS §",
    "CREATE INDEX i ON users (email) TABLESPACE §",
    "CREATE INDEX i ON users (email) INCLUDE §",
  ];
  expect(none.map((sql) => at(sql))).toEqual(none.map(() => null));
});

test("outside a sql block nothing is offered", () => {
  expect(schemaCompletion("user_id uuid REFERENCES ", 24, defaultDialect)).toBeNull();
  const js = "```js\nCREATE TABLE users (id uuid);\nx REFERENCES \n```\n";
  expect(schemaCompletion(js, js.indexOf("REFERENCES ") + 11, defaultDialect)).toBeNull();
});

test("a comment is what the lexer says it is: two hyphens in a string or a quoted name are text, and a block comment is a comment", () => {
  // The critic's M21-P2-3, and the block comment that checking it found.
  const types = ["mood", "bigint", "bigserial", "bit"];
  expect(labels(column("a text DEFAULT '--', b t§"))?.slice(0, 4)).toEqual(types);
  expect(labels(column('a text, "odd--name" t§'))?.slice(0, 4)).toEqual(types);
  expect(at(column("id uuid, -- a note §"))).toBeNull();
  expect(at(column("id uuid /* a note §"))).toBeNull();
  expect(at(column("id uuid /* a note\n  on two lines §"))).toBeNull();
  // Past a comment that has ended, the list is back.
  expect(labels(column("id uuid, -- a note\n  b t§"))?.slice(0, 4)).toEqual(types);
  expect(labels(column("id uuid /* a note */ N§"))?.slice(0, 2)).toEqual(["NOT NULL", "PRIMARY KEY"]);
});
