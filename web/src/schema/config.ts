/** How a constraint or an index is named. `{table}`, `{column}` and `{rule}` stand for the names it is made from. */
export interface NamingConvention {
  readonly pk: string;
  readonly fk: string;
  readonly unique: string;
  readonly index: string;
  readonly check: string;
}

/** What `.margin/schema.json` holds (M21.3): how names are made, and groups of columns a table can take whole. */
export interface SchemaConfig {
  readonly naming: NamingConvention;
  readonly groups: Readonly<Record<string, readonly string[]>>;
}

/** The names the sql snippets have made since M18.2, and their one group of columns. */
export const defaultSchemaConfig: SchemaConfig = {
  naming: { pk: "pk_{table}", fk: "fk_{table}_{column}", unique: "uq_{table}_{column}", index: "idx_{table}_{column}", check: "ck_{table}_{rule}" },
  groups: { audit: ["created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP", "updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP"] },
};

/** A schema file as read: what it holds over the defaults, or why Margin could not use it. */
export type SchemaConfigFile = { readonly config: SchemaConfig } | { readonly problem: string };

type Fields = Readonly<Record<string, unknown>>;

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const unknownField = (fields: Fields, known: readonly string[]): string | undefined => Object.keys(fields).find((key) => !known.includes(key));

/** What each kind of name is made from. A pattern that asks for anything else could not be filled in. */
const parts: Readonly<Record<keyof NamingConvention, readonly string[]>> = { pk: ["table"], fk: ["table", "column"], unique: ["table", "column"], index: ["table", "column"], check: ["table", "rule"] };

/** The part each kind's pattern must hold. Without it a table's two unique constraints, or every table's key, would share one name. */
const telling: Readonly<Record<keyof NamingConvention, string>> = { pk: "table", fk: "column", unique: "column", index: "column", check: "rule" };

/** The triggers of the sql snippets that are not groups. A group of one of these names would take that snippet's place without a word. */
export const takenGroupNames: readonly string[] = ["table", "pk", "fk", "uq", "check", "idx"];

function namingOf(value: unknown): NamingConvention | string {
  if (!isFields(value)) return "Its naming is not a set of names.";
  const stray = unknownField(value, Object.keys(parts));
  if (stray !== undefined) return `Its naming has a name Margin does not know, ${stray}.`;
  const naming = { ...defaultSchemaConfig.naming };
  for (const kind of Object.keys(parts) as (keyof NamingConvention)[]) {
    const pattern = value[kind];
    if (pattern === undefined) continue;
    if (typeof pattern !== "string" || pattern === "") return `Its naming for ${kind} is not text.`;
    const allowed = parts[kind];
    const asked = [...pattern.matchAll(/\{([^{}]*)\}/g)].map((match) => match[1] ?? "");
    const wrong = asked.find((part) => !allowed.includes(part));
    if (wrong !== undefined && /^(?:table|column|rule)$/.test(wrong)) return `Its naming for ${kind} uses {${wrong}}, and ${kind} can use ${allowed.map((part) => `{${part}}`).join(" and ")}.`;
    if (wrong !== undefined || !/^\w*$/.test(pattern.replace(/\{[^{}]*\}/g, ""))) return `Its naming for ${kind}, "${pattern}", holds a character a name cannot.`;
    const needed = telling[kind];
    if (!asked.includes(needed)) return `Its naming for ${kind}, "${pattern}", needs {${needed}}, or ${kind === "pk" ? "every table's key" : "two in one table"} would have one name.`;
    naming[kind] = pattern;
  }
  return naming;
}

function groupsOf(value: unknown): SchemaConfig["groups"] | string {
  if (!isFields(value)) return "Its groups are not a set of lists.";
  // A map, since a group may be named __proto__ or toString, which an object would not keep as its own.
  const groups = new Map<string, readonly string[]>(Object.entries(defaultSchemaConfig.groups));
  for (const [name, columns] of Object.entries(value)) {
    if (!/^[A-Za-z_]\w*$/.test(name)) return `Its group "${name}" needs a name of letters, digits and underscores.`;
    if (takenGroupNames.includes(name)) return `Its group ${name} has a built-in snippet's name. The names ${takenGroupNames.slice(0, -1).join(", ")} and ${takenGroupNames.at(-1)} are taken.`;
    if (!Array.isArray(columns) || columns.length === 0 || !columns.every((column): column is string => typeof column === "string" && column.trim() !== "")) return `Its group ${name} needs a list of column definitions.`;
    groups.set(name, columns);
  }
  return Object.fromEntries(groups);
}

/**
 * Reads `.margin/schema.json`: `{"version": 1, "naming": {"pk", "fk", "unique", "index", "check"},
 * "groups": {name: [column definition, ...]}}`. A name the file leaves out keeps its default, and
 * a group is added to the built-in ones or takes a built-in one's place. One fault fails the whole
 * file, with a sentence that names it, so a typing mistake is never half applied.
 */
export function parseSchemaConfig(text: string): SchemaConfigFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { problem: "It is not valid JSON." };
  }
  if (!isFields(json) || json.version === undefined) return { problem: "It needs a version." };
  if (json.version !== 1) return { problem: `Its version is ${String(json.version)}, and this Margin reads version 1.` };
  const stray = unknownField(json, ["version", "naming", "groups"]);
  if (stray !== undefined) return { problem: `It has a field Margin does not know, ${stray}.` };
  const naming = json.naming === undefined ? defaultSchemaConfig.naming : namingOf(json.naming);
  if (typeof naming === "string") return { problem: naming };
  const groups = json.groups === undefined ? defaultSchemaConfig.groups : groupsOf(json.groups);
  return typeof groups === "string" ? { problem: groups } : { config: { naming, groups } };
}

/**
 * What native's `schemaConfig` message leaves the page with: the file's settings, or the defaults
 * and the sentence to show when the file is there and cannot be used. No text and no problem is no file.
 */
export function schemaConfigFrom(file: { text?: string; problem?: string }): { config: SchemaConfig; notice?: string } {
  const read: SchemaConfigFile = file.problem !== undefined ? { problem: file.problem } : file.text === undefined ? { config: defaultSchemaConfig } : parseSchemaConfig(file.text);
  return "problem" in read ? { config: defaultSchemaConfig, notice: `Margin could not use .margin/schema.json. ${read.problem}` } : { config: read.config };
}

/**
 * The kinds of name the settings file itself states (M23.5). The config always holds a whole
 * convention, the file's names over the defaults, and Review's naming rule must judge only what
 * the user wrote down. A file that cannot be used, or no file, states none.
 */
export function statedNaming(text: string | undefined): Partial<NamingConvention> {
  const read = text === undefined ? undefined : parseSchemaConfig(text);
  if (text === undefined || !read || "problem" in read) return {};
  const json: unknown = JSON.parse(text);
  const written = isFields(json) && isFields(json.naming) ? Object.keys(json.naming) : [];
  return Object.fromEntries(Object.entries(read.config.naming).filter(([kind]) => written.includes(kind)));
}

let held: SchemaConfig = defaultSchemaConfig;
let stated: Partial<NamingConvention> = {};

/** The settings the page holds now, for whatever makes a name or adds a group. */
export function schemaConfig(): SchemaConfig {
  return held;
}

/** The kinds of name the folder's file states, for Review. */
export function namingStated(): Partial<NamingConvention> {
  return stated;
}

export function setSchemaConfig(config: SchemaConfig, named: Partial<NamingConvention> = {}): void {
  held = config;
  stated = named;
}
