import { globMatches } from "./editorconfig";

// M24.53: a note's front matter against a JSON Schema, and which schema names the note.

/** What breaks the schema: a key path, such as `tags[1]` or `author.name`, and what is wrong. */
export interface SchemaProblem {
  path: string;
  message: string;
}

/** One line of `.margin/frontmatter.json`: the notes a glob matches, and their schema file. */
export interface SchemaEntry {
  files: string;
  schema: string;
}

type Mapping = Record<string, unknown>;

function isMapping(value: unknown): value is Mapping {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const checked = new Set(["type", "enum", "const", "required", "properties", "additionalProperties", "items", "minItems", "maxItems", "minLength", "maxLength", "pattern", "minimum", "maximum", "allOf", "$ref"]);
const annotations = new Set(["$schema", "$id", "$comment", "title", "description", "default", "examples", "definitions", "$defs", "readOnly", "writeOnly", "deprecated"]);

const typeWords: Readonly<Record<string, string>> = { string: "a string", number: "a number", integer: "a whole number", boolean: "true or false", array: "a list", object: "a mapping", null: "empty" };

function hasType(value: unknown, type: unknown): boolean {
  switch (type) {
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number";
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "boolean":
      return typeof value === "boolean";
    case "array":
      return Array.isArray(value);
    case "object":
      return isMapping(value);
    case "null":
      return value === null;
    default:
      return true;
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const keyPath = (path: string, key: string) => (path === "" ? key : `${path}.${key}`);
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The schema a `$ref` names inside its own file, under definitions or $defs, or undefined. */
function resolve(ref: string, root: unknown): unknown {
  if (ref === "#") return root;
  const found = /^#\/(definitions|\$defs)\/(.+)$/.exec(ref);
  if (!found || !isMapping(root)) return undefined;
  const group = root[found[1] ?? ""];
  return isMapping(group) ? group[(found[2] ?? "").replace(/~1/g, "/").replace(/~0/g, "~")] : undefined;
}

interface Run {
  root: unknown;
  problems: SchemaProblem[];
}

/** The keywords anywhere in the schema that Margin does not check, through its properties, items, allOf and definitions. */
function unchecked(schema: unknown, found: Set<string>, depth = 0): Set<string> {
  if (!isMapping(schema) || depth > 32) return found;
  for (const key of Object.keys(schema)) if (!checked.has(key) && !annotations.has(key)) found.add(key);
  const inner = [
    ...Object.values(isMapping(schema.properties) ? schema.properties : {}),
    ...Object.values(isMapping(schema.definitions) ? schema.definitions : {}),
    ...Object.values(isMapping(schema.$defs) ? schema.$defs : {}),
    ...(Array.isArray(schema.allOf) ? schema.allOf : []),
    schema.items,
    schema.additionalProperties,
  ];
  for (const part of inner) unchecked(part, found, depth + 1);
  return found;
}

function validate(value: unknown, schema: unknown, path: string, run: Run, depth: number): void {
  if (!isMapping(schema)) return;
  const say = (message: string, at = path) => run.problems.push({ path: at, message });
  if (typeof schema.$ref === "string") {
    const target = resolve(schema.$ref, run.root);
    if (target === undefined || depth > 32) say(`The schema's $ref ${schema.$ref} leads nowhere`);
    else validate(value, target, path, run, depth + 1);
  }
  if (Array.isArray(schema.allOf)) for (const part of schema.allOf) validate(value, part, path, run, depth + 1);
  if (schema.type !== undefined) {
    const types: unknown[] = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((type) => hasType(value, type))) return void say(`Must be ${types.map((type) => typeWords[String(type)] ?? String(type)).join(" or ")}`);
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((option) => same(option, value))) return void say(`Must be one of ${schema.enum.map(String).join(", ")}`);
  if ("const" in schema && !same(schema.const, value)) return void say(`Must be ${String(schema.const)}`);
  if (typeof value === "string") {
    const length = [...value].length;
    if (typeof schema.minLength === "number" && length < schema.minLength) say(`Must be at least ${count(schema.minLength, "character", "characters")}`);
    if (typeof schema.maxLength === "number" && length > schema.maxLength) say(`Must be at most ${count(schema.maxLength, "character", "characters")}`);
    if (typeof schema.pattern === "string") {
      let pattern: RegExp | null = null;
      try {
        pattern = new RegExp(schema.pattern, "u");
      } catch {
        say(`The schema's pattern ${schema.pattern} is not a regular expression`);
      }
      if (pattern !== null && !pattern.test(value)) say(`Must match ${schema.pattern}`);
    }
  }
  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) say(`Must be at least ${schema.minimum}`);
    if (typeof schema.maximum === "number" && value > schema.maximum) say(`Must be at most ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) say(`Must hold at least ${count(schema.minItems, "item", "items")}`);
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) say(`Must hold at most ${count(schema.maxItems, "item", "items")}`);
    if (isMapping(schema.items)) value.forEach((item, index) => validate(item, schema.items, `${path}[${index}]`, run, depth + 1));
  }
  if (isMapping(value)) {
    if (Array.isArray(schema.required)) for (const key of schema.required) if (typeof key === "string" && !(key in value)) say("Missing", keyPath(path, key));
    const properties = isMapping(schema.properties) ? schema.properties : {};
    for (const [key, rule] of Object.entries(properties)) if (key in value) validate(value[key], rule, keyPath(path, key), run, depth + 1);
    const extra = schema.additionalProperties;
    for (const key of Object.keys(value)) {
      if (key in properties) continue;
      if (extra === false) say("Not in the schema", keyPath(path, key));
      else if (isMapping(extra)) validate(value[key], extra, keyPath(path, key), run, depth + 1);
    }
  }
}

/**
 * What in `data`, a note's front matter as YAML reads it, breaks `schema`, in the order a reader
 * meets it, and the keywords anywhere in the schema that Margin does not check. A value of the
 * wrong type is not checked further.
 */
export function checkFrontMatter(data: unknown, schema: unknown): { problems: SchemaProblem[]; skipped: string[] } {
  const run: Run = { root: schema, problems: [] };
  validate(data, schema, "", run, 0);
  return { problems: run.problems, skipped: [...unchecked(schema, new Set())].sort() };
}

/** `.margin/frontmatter.json`: `{"version": 1, "schemas": [{"files": "Blog/**", "schema": "schemas/post.yaml"}]}`. */
export function parseSchemaMap(text: string): { entries: SchemaEntry[] } | { problem: string } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { problem: ".margin/frontmatter.json is not JSON." };
  }
  if (!isMapping(data) || data.version !== 1) return { problem: ".margin/frontmatter.json must say version 1." };
  if (!Array.isArray(data.schemas)) return { problem: ".margin/frontmatter.json needs a schemas list." };
  const entries: SchemaEntry[] = [];
  for (const [index, entry] of data.schemas.entries()) {
    if (!isMapping(entry) || typeof entry.files !== "string" || typeof entry.schema !== "string") return { problem: `.margin/frontmatter.json: schemas[${index}] needs files and schema.` };
    entries.push({ files: entry.files, schema: entry.schema });
  }
  return { entries };
}

/** The schema file for a note: its own `$schema`, or else the first entry whose glob matches its path from the notes folder. */
export function schemaPathFor(data: unknown, notePath: string, entries: readonly SchemaEntry[]): string | null {
  if (isMapping(data) && typeof data.$schema === "string" && data.$schema.trim() !== "") return data.$schema.trim();
  return entries.find((entry) => globMatches(entry.files, notePath))?.schema ?? null;
}
