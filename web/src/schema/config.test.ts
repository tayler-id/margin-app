import { expect, test } from "vitest";
import { defaultSchemaConfig, parseSchemaConfig, schemaConfigFrom, statedNaming } from "./config";

const audit = ["created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP", "updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP"];
const defaults = {
  naming: { pk: "pk_{table}", fk: "fk_{table}_{column}", unique: "uq_{table}_{column}", index: "idx_{table}_{column}", check: "ck_{table}_{rule}" },
  groups: { audit },
};

const problemOf = (value: unknown): string | undefined => {
  const read = parseSchemaConfig(typeof value === "string" ? value : JSON.stringify(value));
  return "problem" in read ? read.problem : undefined;
};

test("with no file the names are the ones the sql snippets have used since M18.2, and audit is the one group", () => {
  expect(defaultSchemaConfig).toEqual(defaults);
  expect(schemaConfigFrom({})).toEqual({ config: defaults });
});

// What Open Schema Settings writes into a folder with no file (M39.4), NoteSchemaFile.defaultText in native.
const written = `{
  "version": 1,
  "naming": {
    "pk": "pk_{table}",
    "fk": "fk_{table}_{column}",
    "unique": "uq_{table}_{column}",
    "index": "idx_{table}_{column}",
    "check": "ck_{table}_{rule}"
  },
  "groups": {}
}
`;

test("the file Open Schema Settings writes gives the defaults and no notice", () => {
  expect(schemaConfigFrom({ text: written })).toEqual({ config: defaultSchemaConfig });
  expect(statedNaming(written)).toEqual(defaultSchemaConfig.naming);
});

test("a good file's naming and groups are read as written", () => {
  const file = {
    version: 1,
    naming: { pk: "{table}_pkey", fk: "{table}_{column}_fkey", unique: "{table}_{column}_key", index: "{table}_{column}_idx", check: "{table}_{rule}_check" },
    groups: { audit: ["created_at timestamptz NOT NULL DEFAULT now()"], soft_delete: ["deleted_at timestamptz"] },
  };
  expect(parseSchemaConfig(JSON.stringify(file))).toEqual({ config: { naming: file.naming, groups: file.groups } });
  expect(schemaConfigFrom({ text: JSON.stringify(file) })).toEqual({ config: { naming: file.naming, groups: file.groups } });
});

test("what a file leaves out keeps its default, and a group it names is added to the built-in one", () => {
  expect(parseSchemaConfig('{"version": 1}')).toEqual({ config: defaults });
  expect(parseSchemaConfig('{"version": 1, "naming": {"pk": "{table}_pkey"}}')).toEqual({ config: { naming: { ...defaults.naming, pk: "{table}_pkey" }, groups: defaults.groups } });
  expect(parseSchemaConfig('{"version": 1, "groups": {"owner": ["owner_id bigint NOT NULL"]}}')).toEqual({ config: { naming: defaults.naming, groups: { audit, owner: ["owner_id bigint NOT NULL"] } } });
});

test("a file that cannot be used keeps the defaults, and each fault has a sentence that names it", () => {
  expect(problemOf("{ not json")).toBe("It is not valid JSON.");
  expect(problemOf("[]")).toBe("It needs a version.");
  expect(problemOf({ naming: {} })).toBe("It needs a version.");
  expect(problemOf({ version: 2 })).toBe("Its version is 2, and this Margin reads version 1.");
  expect(problemOf({ version: 1, names: {} })).toBe("It has a field Margin does not know, names.");
  expect(problemOf({ version: 1, naming: [] })).toBe("Its naming is not a set of names.");
  expect(problemOf({ version: 1, naming: { primary: "x" } })).toBe("Its naming has a name Margin does not know, primary.");
  expect(problemOf({ version: 1, naming: { pk: 5 } })).toBe("Its naming for pk is not text.");
  expect(problemOf({ version: 1, naming: { pk: "" } })).toBe("Its naming for pk is not text.");
  expect(problemOf({ version: 1, naming: { pk: "pk {table}" } })).toBe('Its naming for pk, "pk {table}", holds a character a name cannot.');
  expect(problemOf({ version: 1, naming: { pk: "pk_{column}" } })).toBe("Its naming for pk uses {column}, and pk can use {table}.");
  expect(problemOf({ version: 1, naming: { fk: "fk_{rule}" } })).toBe("Its naming for fk uses {rule}, and fk can use {table} and {column}.");
  expect(problemOf({ version: 1, naming: { check: "ck_{column}" } })).toBe("Its naming for check uses {column}, and check can use {table} and {rule}.");
  expect(problemOf({ version: 1, groups: [] })).toBe("Its groups are not a set of lists.");
  expect(problemOf({ version: 1, groups: { "two words": ["a int"] } })).toBe('Its group "two words" needs a name of letters, digits and underscores.');
  expect(problemOf({ version: 1, groups: { audit: "created_at" } })).toBe("Its group audit needs a list of column definitions.");
  expect(problemOf({ version: 1, groups: { audit: [] } })).toBe("Its group audit needs a list of column definitions.");
  expect(problemOf({ version: 1, groups: { audit: ["a int", " "] } })).toBe("Its group audit needs a list of column definitions.");
});

test("the page's sentence names the file, for a fault of its own and for one native found", () => {
  expect(schemaConfigFrom({ text: "{ not json" })).toEqual({ config: defaults, notice: "Margin could not use .margin/schema.json. It is not valid JSON." });
  expect(schemaConfigFrom({ problem: "It is not UTF-8 text." })).toEqual({ config: defaults, notice: "Margin could not use .margin/schema.json. It is not UTF-8 text." });
});

test("a pattern must hold the part that tells two names of its kind apart", () => {
  // The critic's M21-P2-1: {"unique": "uq"} named every unique constraint in a table uq.
  expect(problemOf({ version: 1, naming: { pk: "pk" } })).toBe('Its naming for pk, "pk", needs {table}, or every table\'s key would have one name.');
  expect(problemOf({ version: 1, naming: { unique: "uq_{table}" } })).toBe('Its naming for unique, "uq_{table}", needs {column}, or two in one table would have one name.');
  expect(problemOf({ version: 1, naming: { fk: "fk_{table}" } })).toBe('Its naming for fk, "fk_{table}", needs {column}, or two in one table would have one name.');
  expect(problemOf({ version: 1, naming: { index: "idx" } })).toBe('Its naming for index, "idx", needs {column}, or two in one table would have one name.');
  expect(problemOf({ version: 1, naming: { check: "ck_{table}" } })).toBe('Its naming for check, "ck_{table}", needs {rule}, or two in one table would have one name.');
  // The other part is the file's to leave out.
  expect(problemOf({ version: 1, naming: { fk: "fk_{column}", unique: "{column}_key", index: "{column}_idx", check: "{rule}_check" } })).toBeUndefined();
});

test("a group cannot take the name of a snippet that names a constraint, and any other name is a group", () => {
  // The critic's M21-P2-2: a group named pk silently took the pk snippet's place.
  for (const name of ["table", "pk", "fk", "uq", "check", "idx"]) {
    expect(problemOf({ version: 1, groups: { [name]: ["a int"] } }), name).toBe(`Its group ${name} has a built-in snippet's name. The names table, pk, fk, uq, check and idx are taken.`);
  }
  // The critic's M21-P2-4: a group named __proto__ vanished without a word.
  const read = parseSchemaConfig('{"version":1,"groups":{"__proto__":["x int"],"toString":["y int"]}}');
  if ("problem" in read) throw new Error(read.problem);
  expect(Object.keys(read.config.groups)).toEqual(["audit", "__proto__", "toString"]);
  expect(Object.entries(read.config.groups).slice(1)).toEqual([["__proto__", ["x int"]], ["toString", ["y int"]]]);
});

test("the kinds of name a settings file states are those it writes itself, and a file that cannot be used states none (M23.5)", () => {
  expect(statedNaming('{"version": 1, "naming": {"pk": "{table}_pkey", "index": "ix_{table}_{column}"}}')).toEqual({ pk: "{table}_pkey", index: "ix_{table}_{column}" });
  expect(statedNaming('{"version": 1}')).toEqual({});
  expect(statedNaming('{"version": 1, "groups": {"audit": ["created_at timestamptz"]}}')).toEqual({});
  expect(statedNaming(undefined)).toEqual({});
  // One fault fails the whole file, so its naming is not half taken.
  expect(statedNaming('{"version": 1, "naming": {"pk": "{table}_pkey", "fk": "fk"}}')).toEqual({});
  expect(statedNaming("not json")).toEqual({});
});
