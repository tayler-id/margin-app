import { expect, test } from "vitest";
import { expandSnippet } from "../snippets/expand";
import { abbrevFaults, abbrevFixtures } from "./abbrev-fixtures";
import { abbrevIn, longestAbbrev, parseAbbrev, previewAbbrev, printAbbrev } from "./abbrev";
import { defaultSchemaConfig, parseSchemaConfig, type SchemaConfig } from "./config";

const values = { TITLE: "", DATE: "", TIME: "", CLIPBOARD: "" };

/** An abbreviation's expansion as text and stops, or the fault it has. */
function expanded(abbreviation: string, config: SchemaConfig = defaultSchemaConfig) {
  const node = parseAbbrev(abbreviation, Object.keys(config.groups));
  return "error" in node ? node : expandSnippet(printAbbrev(node, config), values);
}

test.each(abbrevFixtures.map(({ abbreviation, sql, rule }) => [abbreviation, sql, rule] as const))("%s expands to its SQL", (abbreviation, sql) => {
  const found = expanded(abbreviation);
  expect("error" in found ? found : found.text).toBe(sql);
});

test.each(abbrevFaults.map(({ abbreviation, error, at }) => [abbreviation, error, at] as const))("%s is refused with a sentence and the place of the fault", (abbreviation, error, at) => {
  expect(parseAbbrev(abbreviation, ["audit"])).toEqual({ error, at });
});

test("the plan's example parses to a table of two columns with their modifiers, and expands to the table the plan names", () => {
  const found = expanded("table:users>id:uuid.pk+email:text.required.unique");
  expect("error" in found ? found : found.text).toBe("CREATE TABLE users (\n  id uuid,\n  email text NOT NULL,\n  CONSTRAINT pk_users PRIMARY KEY (id),\n  CONSTRAINT uq_users_email UNIQUE (email)\n);");
  expect(parseAbbrev("table:users>id:uuid.pk+email:text.required.unique", ["audit"])).toEqual({
    kind: "table",
    name: "users",
    children: [
      { kind: "column", name: "id", type: "uuid", modifiers: ["pk"] },
      { kind: "column", name: "email", type: "text", modifiers: ["required", "unique"] },
    ],
  });
  expect(parseAbbrev("table:orders>user_id:uuid.ref(users.id)+team:bigint.ref(teams)+audit", ["audit"])).toEqual({
    kind: "table",
    name: "orders",
    children: [
      { kind: "column", name: "user_id", type: "uuid", modifiers: [], ref: { table: "users", column: "id" } },
      { kind: "column", name: "team", type: "bigint", modifiers: [], ref: { table: "teams" } },
      { kind: "group", name: "audit" },
    ],
  });
  // A modifier written twice counts once, and the tree keeps them in the order written.
  expect(parseAbbrev("table:t>a:int.pk.required.pk", [])).toEqual({ kind: "table", name: "t", children: [{ kind: "column", name: "a", type: "int", modifiers: ["pk", "required"] }] });
  expect(parseAbbrev("table:t>a:int.unique.required.index.pk", [])).toEqual({ kind: "table", name: "t", children: [{ kind: "column", name: "a", type: "int", modifiers: ["unique", "required", "index", "pk"] }] });
});

test("the table's name and each column's name are fields, linked to every constraint and index named after them", () => {
  const found = expanded("table:users>id:uuid.pk+email:text.unique.index");
  if ("error" in found) throw new Error(found.error);
  const { text, stops } = found;
  expect(text).toBe("CREATE TABLE users (\n  id uuid,\n  email text,\n  CONSTRAINT pk_users PRIMARY KEY (id),\n  CONSTRAINT uq_users_email UNIQUE (email)\n);\nCREATE INDEX idx_users_email ON users (email);");
  const places = (word: string): number[] => [...text.matchAll(new RegExp(`\\b${word}\\b|(?<=_)${word}(?=[_ ]|$)`, "g"))].map((match) => match.index ?? -1);
  const where = (index: number) => stops.find((stop) => stop.index === index)?.ranges.map(({ from }) => from);
  // users: the table, pk_users, uq_users_email, idx_users_email and ON users.
  expect(where(1)).toEqual(places("users"));
  expect(where(1)?.length).toBe(5);
  // id: the column and the key's list. email: the column, both names and both lists.
  expect(where(2)).toEqual(places("id"));
  expect(where(2)?.length).toBe(2);
  expect(where(3)).toEqual(places("email"));
  expect(where(3)?.length).toBe(5);
  expect(stops.map(({ index }) => index)).toEqual([1, 2, 3, 0]);
});

test("names follow the settings' convention, and a group's columns are the settings' own", () => {
  const config: SchemaConfig = {
    naming: { ...defaultSchemaConfig.naming, pk: "{table}_pkey", unique: "{table}_{column}_key", index: "{column}_on_{table}", fk: "{table}_{column}_fkey" },
    groups: { stamps: ["made_at timestamptz NOT NULL DEFAULT now()"] },
  };
  const found = expanded("table:users>id:uuid.pk+email:text.unique.index+team_id:bigint.ref(teams.id)+stamps", config);
  expect("error" in found ? found : found.text).toBe(
    [
      "CREATE TABLE users (",
      "  id uuid,",
      "  email text,",
      "  team_id bigint,",
      "  made_at timestamptz NOT NULL DEFAULT now(),",
      "  CONSTRAINT users_pkey PRIMARY KEY (id),",
      "  CONSTRAINT users_email_key UNIQUE (email),",
      "  CONSTRAINT users_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams (id)",
      ");",
      "CREATE INDEX email_on_users ON users (email);",
    ].join("\n"),
  );
  // A group the settings do not have is a fault at its place, and audit is one only while the settings have it.
  expect(parseAbbrev("table:users>id:uuid+audit", ["stamps"])).toEqual({ error: "No group is named audit. A column needs a type, as in audit:uuid.", at: 20 });
});

test("the fixtures cover every modifier, a group and a sized type, and no two share an abbreviation", () => {
  const all = abbrevFixtures.map(({ abbreviation }) => abbreviation).join(" ");
  expect([".pk", ".required", ".unique", ".index", ".ref(", "+audit", "(10,2)"].filter((part) => !all.includes(part))).toEqual([]);
  expect(new Set(abbrevFixtures.map(({ abbreviation }) => abbreviation)).size).toBe(abbrevFixtures.length);
  expect(new Set(abbrevFaults.map(({ abbreviation }) => abbreviation)).size).toBe(abbrevFaults.length);
});

test("Table: and TABLE: work as table: does, since macOS capitalizes a line's first letter (issue #6)", () => {
  expect(abbrevIn("Table:users>id:uuid", 8)).toEqual({ from: 0, to: 19 });
  expect(expanded("Table:users>id:uuid.pk")).toEqual(expanded("table:users>id:uuid.pk"));
  expect(expanded("TABLE:users>id:uuid")).toEqual(expanded("table:users>id:uuid"));
});

test("the abbreviation at a caret is the run with no blank in it that starts with table:", () => {
  const line = "table:users>id:uuid.pk";
  expect(abbrevIn(line, line.length)).toEqual({ from: 0, to: 22 });
  expect(abbrevIn(line, 0)).toEqual({ from: 0, to: 22 });
  expect(abbrevIn(line, 9)).toEqual({ from: 0, to: 22 });
  // Text around it on the line is not part of it, and a caret past a blank is not in it.
  expect(abbrevIn("  table:users>id:uuid -- soon", 12)).toEqual({ from: 2, to: 21 });
  expect(abbrevIn("  table:users>id:uuid -- soon", 22)).toBeNull();
  expect(abbrevIn("table:users>id:uuid ", 20)).toBeNull();
  // A size with a blank in it ends the run, which the reader then refuses as an open parenthesis.
  expect(abbrevIn("table:t>a:numeric(10, 2)", 21)).toEqual({ from: 0, to: 21 });
  // The start is table: and nothing else: not a word that ends in it, not the snippet's trigger, not SQL.
  expect(abbrevIn("mytable:users>id:uuid", 21)).toBeNull();
  expect(abbrevIn("table", 5)).toBeNull();
  expect(abbrevIn("CREATE TABLE users (", 12)).toBeNull();
  expect(abbrevIn("", 0)).toBeNull();
  expect(abbrevIn("table:", 6)).toEqual({ from: 0, to: 6 });
});

test("a run longer than the longest abbreviation is not read, from either side of the caret", () => {
  expect(longestAbbrev).toBe(2000);
  const longest = "table:t>" + "a".repeat(longestAbbrev - 8);
  expect(abbrevIn(longest, longest.length)).toEqual({ from: 0, to: 2000 });
  expect(abbrevIn(longest, 0)).toEqual({ from: 0, to: 2000 });
  expect(abbrevIn(longest + "a", longest.length + 1)).toBeNull();
  expect(abbrevIn(longest + "a", 0)).toBeNull();
  expect(abbrevIn(longest + "a", 1000)).toBeNull();
  // The scan stops at the bound. It does not walk the megabyte and then refuse it.
  const huge = "table:t>" + "a".repeat(1_000_000);
  let asked = 0;
  const counted = { length: huge.length, charAt: (at: number) => ((asked += 1), huge.charAt(at)), startsWith: (text: string, at: number) => huge.startsWith(text, at) } as unknown as string;
  expect(abbrevIn(counted, 500_000)).toBeNull();
  expect(asked).toBeLessThanOrEqual(longestAbbrev + 1);
});

test("a preview is the expansion line by line, by the settings, or the fault and its place", () => {
  expect(previewAbbrev("table:users>id:uuid.pk+email:text.required.unique", defaultSchemaConfig)).toEqual({
    lines: ["CREATE TABLE users (", "  id uuid,", "  email text NOT NULL,", "  CONSTRAINT pk_users PRIMARY KEY (id),", "  CONSTRAINT uq_users_email UNIQUE (email)", ");"],
  });
  const config: SchemaConfig = { naming: { ...defaultSchemaConfig.naming, pk: "{table}_pkey" }, groups: { stamps: ["made_at timestamptz"] } };
  expect(previewAbbrev("table:users>id:uuid.pk+stamps", config)).toEqual({ lines: ["CREATE TABLE users (", "  id uuid,", "  made_at timestamptz,", "  CONSTRAINT users_pkey PRIMARY KEY (id)", ");"] });
  expect(previewAbbrev("table:users>id:uuid.pk+audit", config)).toEqual({ error: "No group is named audit. A column needs a type, as in audit:uuid.", at: 23 });
  expect(previewAbbrev("table:users>id:", defaultSchemaConfig)).toEqual({ error: "A type goes here.", at: 15 });
});

test("the group the Schema Settings sheet shows as an example works once saved in the file", () => {
  const file = parseSchemaConfig('{ "version": 1, "groups": { "soft_delete": ["deleted_at timestamp"] } }');
  if (!("config" in file)) throw new Error(`the example file has a problem: ${file.problem}`);
  const found = expanded("table:posts>id:uuid.pk+soft_delete", file.config);
  expect("error" in found ? found : found.text).toBe(["CREATE TABLE posts (", "  id uuid,", "  deleted_at timestamp,", "  CONSTRAINT pk_posts PRIMARY KEY (id)", ");"].join("\n"));
});
