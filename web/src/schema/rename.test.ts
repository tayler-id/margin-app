import { expect, test } from "vitest";
import { ownName, planSchemaRename, renamedKey, type RenameEdits } from "./rename";

const fence = (sql: string, language = "sql"): string => "```" + language + "\n" + sql + "\n```\n";

/** A note's text after its edits, applied from the last to the first. */
function applied(text: string, edits: RenameEdits | undefined): string {
  let out = text;
  for (const { from, to, insert } of [...(edits?.changes ?? [])].sort((a, b) => b.from - a.from)) out = out.slice(0, from) + insert + out.slice(to);
  return out;
}

const schema =
  "# Shop\n\nThe users table holds people.\n\n" +
  fence("CREATE TABLE users (\n  id uuid PRIMARY KEY,\n  email text UNIQUE\n);\nCREATE TABLE orders (\n  id uuid PRIMARY KEY,\n  user_id uuid REFERENCES users (id),\n  email text\n);\nCREATE INDEX idx_users_email ON users (email);");
const other =
  "Reports read users and orders.\n\n" +
  fence("ALTER TABLE users ADD COLUMN team_id integer;\nCREATE TABLE logins (user_id uuid, FOREIGN KEY (user_id) REFERENCES public.users (id));\nCREATE INDEX idx_logins ON logins (user_id);") +
  "\n" +
  fence("users = load('users')", "python") +
  "\nAsk the `users` owner.\n";
const notes = [
  { id: "Schema.md", text: schema },
  { id: "Reports.md", text: other },
  { id: "Diary.md", text: "I met some users today.\n" },
];
const plan = (kind: "table" | "column", table: string, from: string, to: string): RenameEdits[] => planSchemaRename({ kind, table, from, to, notes });
const after = (edits: readonly RenameEdits[], id: string): string => applied(notes.find((note) => note.id === id)?.text ?? "", edits.find((each) => each.id === id));

test("a table's new name goes to its definition and to every reference in a sql block of any note, and nowhere else", () => {
  const edits = plan("table", "users", "users", "people");
  expect(edits.map(({ id, count }) => [id, count])).toEqual([
    ["Schema.md", 3],
    ["Reports.md", 2],
  ]);
  expect(after(edits, "Schema.md")).toBe(schema.replace("CREATE TABLE users", "CREATE TABLE people").replace("REFERENCES users (id)", "REFERENCES people (id)").replace("ON users (email)", "ON people (email)"));
  // The schema a reference writes stays. Prose, inline code and another language's block are not SQL.
  expect(after(edits, "Reports.md")).toBe(other.replace("ALTER TABLE users", "ALTER TABLE people").replace("public.users (id)", "public.people (id)"));
  expect(after(edits, "Diary.md")).toBe("I met some users today.\n");
});

test("a column's new name goes to its definition, its table's keys and indexes, and each reference to it from another table", () => {
  const edits = plan("column", "users", "id", "user_key");
  expect(edits.map(({ id, count }) => [id, count])).toEqual([
    ["Schema.md", 2],
    ["Reports.md", 1],
  ]);
  // orders.id is another table's column of the same name and stays.
  expect(after(edits, "Schema.md")).toBe(schema.replace("CREATE TABLE users (\n  id uuid", "CREATE TABLE users (\n  user_key uuid").replace("REFERENCES users (id)", "REFERENCES users (user_key)"));
  expect(after(edits, "Reports.md")).toBe(other.replace("public.users (id)", "public.users (user_key)"));
  const email = plan("column", "users", "email", "address");
  expect(email.map(({ id, count }) => [id, count])).toEqual([["Schema.md", 2]]);
  expect(after(email, "Schema.md")).toBe(schema.replace("  email text UNIQUE", "  address text UNIQUE").replace("ON users (email)", "ON users (address)"));
});

test("a new name that is not one plain word is written in quotes, and a name is matched as SQL folds it", () => {
  const edits = plan("table", "USERS", "USERS", "Order Items");
  expect(after(edits, "Schema.md")).toBe(schema.replace("CREATE TABLE users", 'CREATE TABLE "Order Items"').replace("REFERENCES users (id)", 'REFERENCES "Order Items" (id)').replace("ON users (email)", 'ON "Order Items" (email)'));
  const quoted = [{ id: "Q.md", text: fence('CREATE TABLE "Say ""Hi""" (a integer);\nCREATE INDEX i ON "Say ""Hi""" (a);') }];
  const renamed = planSchemaRename({ kind: "table", table: '"Say ""Hi"""', from: '"Say ""Hi"""', to: "greetings", notes: quoted });
  expect(applied(quoted[0]?.text ?? "", renamed[0])).toBe(fence("CREATE TABLE greetings (a integer);\nCREATE INDEX i ON greetings (a);"));
  // A quote in a typed name is doubled, and a name typed in quotes is written as typed.
  const odd = [{ id: "O.md", text: fence("CREATE TABLE t (a integer);") }];
  expect(applied(odd[0]?.text ?? "", planSchemaRename({ kind: "column", table: "t", from: "a", to: 'say "hi"', notes: odd })[0])).toBe(fence('CREATE TABLE t ("say ""hi""" integer);'));
  expect(applied(odd[0]?.text ?? "", planSchemaRename({ kind: "table", table: "t", from: "t", to: '"T"', notes: odd })[0])).toBe(fence('CREATE TABLE "T" (a integer);'));
  // A quoted name keeps its capitals, so "Users" is not users.
  expect(planSchemaRename({ kind: "table", table: '"Users"', from: '"Users"', to: "people", notes })).toEqual([]);
});

test("the count before a new name is given is the plan from a name to itself, and a name with no table plans nothing", () => {
  expect(plan("table", "users", "users", "users").map(({ id, count }) => [id, count])).toEqual([
    ["Schema.md", 3],
    ["Reports.md", 2],
  ]);
  expect(plan("table", "nothing", "nothing", "x")).toEqual([]);
  expect(plan("column", "users", "nothing", "x")).toEqual([]);
  expect(planSchemaRename({ kind: "table", table: "users", from: "users", to: "people", notes: [] })).toEqual([]);
});

test("a typed name folds as SQL folds it under the schema its old name had, and a name alone leaves its schema behind", () => {
  expect(renamedKey("users", "People")).toBe("people");
  expect(renamedKey("app.users", "Orders")).toBe("app.orders");
  expect(renamedKey('app."Order Items"', "lines")).toBe("app.lines");
  expect(renamedKey("public.users", "people")).toBe("people");
  expect(renamedKey("id", "user key")).toBe("user key");
  expect(renamedKey("id", '"ID"')).toBe("ID");
  expect(renamedKey("id", 'say "hi"')).toBe('say "hi"');
  expect(ownName("users")).toBe("users");
  expect(ownName("public.users")).toBe("users");
  expect(ownName('app."Order Items"')).toBe('"Order Items"');
  expect(ownName('"a.b"')).toBe('"a.b"');
});

test("a rename reaches DROP TABLE and COMMENT ON, which name a table and a column as a reference does", () => {
  const text = fence(
    "DROP TABLE IF EXISTS users, orders;\nCREATE TABLE users (id uuid, email text);\nCOMMENT ON TABLE users IS 'People with a login';\nCOMMENT ON COLUMN public.users.email IS 'Where users get email';\nCOMMENT ON INDEX users IS 'not a table';",
  );
  const one = [{ id: "S.md", text }];
  const table = planSchemaRename({ kind: "table", table: "users", from: "users", to: "people", notes: one });
  expect(table.map(({ count }) => count)).toEqual([4]);
  // The words inside a comment's own text stay, and so does a comment on something that is not a table.
  expect(applied(text, table[0])).toBe(
    fence(
      "DROP TABLE IF EXISTS people, orders;\nCREATE TABLE people (id uuid, email text);\nCOMMENT ON TABLE people IS 'People with a login';\nCOMMENT ON COLUMN public.people.email IS 'Where users get email';\nCOMMENT ON INDEX users IS 'not a table';",
    ),
  );
  const column = planSchemaRename({ kind: "column", table: "users", from: "email", to: "address", notes: one });
  expect(column.map(({ count }) => count)).toEqual([2]);
  expect(applied(text, column[0])).toBe(text.replace("email text", "address text").replace("users.email IS", "users.address IS"));
});
