import { load } from "js-yaml";
import { expect, test } from "vitest";
import { checkFrontMatter, parseSchemaMap, schemaPathFor } from "./frontmatter-schema";

// M24.53: a note's front matter against a JSON Schema, and which schema names the note.

const check = (yaml: string, schema: string) => checkFrontMatter(load(yaml), load(schema));

const post = `
type: object
required: [title, status]
additionalProperties: false
properties:
  $schema: {}
  title: { type: string, minLength: 3, maxLength: 40 }
  status: { enum: [draft, review, published] }
  kind: { const: post }
  rating: { type: integer, minimum: 1, maximum: 5 }
  slug: { type: string, pattern: "^[a-z0-9-]+$" }
  date: { type: string }
  tags: { type: array, minItems: 1, maxItems: 3, items: { type: string } }
  draft: { type: boolean }
  author:
    type: object
    required: [name]
    properties: { name: { type: string } }
`;

test("front matter that follows the schema has no problems, and a date counts as a string, as js-yaml 5 reads it", () => {
  expect(check("title: Harbour lights\nstatus: draft\ndate: 2026-11-14\ntags: [pier]\nauthor: { name: Ada }\n", post)).toEqual({ problems: [], skipped: [] });
});

test("required, type, enum and const each name the key and what is wrong", () => {
  expect(check("title: 12\nkind: page\ndraft: yes please\n", post).problems).toEqual([
    { path: "status", message: "Missing" },
    { path: "title", message: "Must be a string" },
    { path: "kind", message: "Must be post" },
    { path: "draft", message: "Must be true or false" },
  ]);
  expect(check("title: Harbour\nstatus: done\n", post).problems).toEqual([{ path: "status", message: "Must be one of draft, review, published" }]);
});

test("lengths, a pattern, bounds and a whole number", () => {
  expect(check(`title: Hi\nstatus: draft\nslug: Harbour Lights\nrating: 7\n`, post).problems).toEqual([
    { path: "title", message: "Must be at least 3 characters" },
    { path: "rating", message: "Must be at most 5" },
    { path: "slug", message: "Must match ^[a-z0-9-]+$" },
  ]);
  expect(check(`title: ${"x".repeat(41)}\nstatus: draft\nrating: 2.5\n`, post).problems).toEqual([
    { path: "title", message: "Must be at most 40 characters" },
    { path: "rating", message: "Must be a whole number" },
  ]);
  expect(check("title: Harbour\nstatus: draft\nrating: 0\n", post).problems).toEqual([{ path: "rating", message: "Must be at least 1" }]);
  expect(check("title: 🌊🌊\nstatus: draft\n", post).problems).toEqual([{ path: "title", message: "Must be at least 3 characters" }]);
});

test("a list's items and size, a nested key, and a key the schema does not allow", () => {
  expect(check("title: Harbour\nstatus: draft\ntags: [pier, 3, a, b]\nauthor: {}\ncolour: red\n", post).problems).toEqual([
    { path: "tags", message: "Must hold at most 3 items" },
    { path: "tags[1]", message: "Must be a string" },
    { path: "author.name", message: "Missing" },
    { path: "colour", message: "Not in the schema" },
  ]);
  expect(check("title: Harbour\nstatus: draft\ntags: []\n", post).problems).toEqual([{ path: "tags", message: "Must hold at least 1 item" }]);
  expect(check("title: Harbour\nstatus: draft\ntags: pier\n", post).problems).toEqual([{ path: "tags", message: "Must be a list" }]);
});

test("allOf, a $ref to the file's own definitions, several types, and the keywords it passes over", () => {
  const schema = `
allOf:
  - $ref: "#/definitions/titled"
  - properties:
      summary: { type: [string, "null"], format: email }
      cover: { oneOf: [{ type: string }] }
definitions:
  titled: { required: [title] }
$defs:
  unused: { type: string }
`;
  expect(check("summary: 4\n", schema)).toEqual({
    problems: [
      { path: "title", message: "Missing" },
      { path: "summary", message: "Must be a string or empty" },
    ],
    skipped: ["format", "oneOf"],
  });
  expect(check("title: x\n", `$ref: "#/definitions/none"\n`).problems).toEqual([{ path: "", message: "The schema's $ref #/definitions/none leads nowhere" }]);
  expect(check("- a\n- b\n", "type: object\n").problems).toEqual([{ path: "", message: "Must be a mapping" }]);
});

test("the note's own $schema wins, then the first glob that matches the note's path, and the map file is read strictly", () => {
  const map = parseSchemaMap('{"version": 1, "schemas": [{"files": "Blog/**", "schema": "schemas/post.yaml"}, {"files": "*.md", "schema": "schemas/note.yaml"}]}');
  expect(map).toEqual({ entries: [{ files: "Blog/**", schema: "schemas/post.yaml" }, { files: "*.md", schema: "schemas/note.yaml" }] });
  const entries = "entries" in map ? map.entries : [];
  expect(schemaPathFor({ $schema: "./own.yaml" }, "Blog/Harbour.md", entries)).toBe("./own.yaml");
  expect(schemaPathFor({ title: "x" }, "Blog/Harbour.md", entries)).toBe("schemas/post.yaml");
  expect(schemaPathFor({}, "Trip/Pier.md", entries)).toBe("schemas/note.yaml");
  expect(schemaPathFor({}, "Trip/Pier.txt", entries)).toBeNull();
  expect(parseSchemaMap('{"version": 2, "schemas": []}')).toEqual({ problem: ".margin/frontmatter.json must say version 1." });
  expect(parseSchemaMap('{"version": 1, "schemas": [{"files": "*.md"}]}')).toEqual({ problem: ".margin/frontmatter.json: schemas[0] needs files and schema." });
  expect(parseSchemaMap("{")).toEqual({ problem: ".margin/frontmatter.json is not JSON." });
});
