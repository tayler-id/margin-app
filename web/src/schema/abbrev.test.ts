import { expect, test } from "vitest";
import { expandSnippet } from "../snippets/expand";
import { abbrevFaults, abbrevFixtures } from "./abbrev-fixtures";
import { parseAbbrev, printAbbrev } from "./abbrev";
import { defaultSchemaConfig, type SchemaConfig } from "./config";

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
