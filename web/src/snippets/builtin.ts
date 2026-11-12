import { defaultSchemaConfig, type SchemaConfig } from "../schema/config";
import { parseSnippet, type SnippetPart } from "./parse";

/** Where a snippet's trigger expands: in prose, or inside a fence with this language. */
export type SnippetScope = "prose" | { readonly fence: string };

export interface Snippet {
  readonly name: string;
  /** The word that Tab expands. Empty for a snippet that only a menu inserts. */
  readonly trigger: string;
  readonly parts: readonly SnippetPart[];
  readonly scope: SnippetScope;
}

const sql = (name: string, trigger: string, body: string): Snippet => ({ name, trigger, parts: parseSnippet(body), scope: { fence: "sql" } });

/** A table of the note, for a foreign key's choices: its name, its columns, and the columns of its primary key. */
export interface SnippetTable {
  readonly name: string;
  readonly columns: readonly string[];
  readonly key: readonly string[];
}

/** Text as a snippet's body holds it, with a backslash before the three characters the syntax reads. */
export const literal = (text: string): string => text.replace(/[\\$}]/g, "\\$&");

/** A name the choice syntax can hold as it is: no comma, no pipe, no blank and none of the three above. */
const choosable = (name: string): boolean => /^[^,|\\$}\s]+$/.test(name);

/** Field `index` of a body: the names to choose from, or a plain field showing `fallback` when there is none to offer. */
function offered(index: number, names: readonly string[], fallback: string): string {
  const choices = [...new Set(names.filter(choosable))];
  return choices.length > 0 ? `\${${index}|${choices.join(",")}|}` : `\${${index}:${fallback}}`;
}

/**
 * One body's fields for the parts of a name. A part is a field the first time the body writes it
 * and a mirror of that field after, so the name follows what the user types wherever the pattern
 * puts the part. The numbers are fixed, so Tab goes table, then column, whatever the pattern's order.
 */
function nameFields(order: Readonly<Record<string, number>>, shown: Readonly<Record<string, string>> = {}) {
  const written = new Set<string>();
  const field = (part: string): string => {
    const index = order[part] ?? 0;
    if (written.has(part)) return `$${index}`;
    written.add(part);
    return `\${${index}:${shown[part] ?? part}}`;
  };
  // A pattern is letters, digits, underscores and its parts, which the settings' reader has checked.
  return { field, named: (pattern: string): string => pattern.replace(/\{(\w+)\}/g, (_, part: string) => field(part)) };
}

function titled(group: string): string {
  const words = group.replace(/_/g, " ");
  return `${words.slice(0, 1).toUpperCase()}${words.slice(1)} columns`;
}

/**
 * The snippets Margin ships, all for a ` ```sql ` block (M18.2, M21.4). A constraint's and an
 * index's name is made by the convention in `.margin/schema.json`, and is linked to the fields
 * it is made of. A foreign key offers the note's tables, and their columns with each table's key
 * first. Each group of columns in the settings is a snippet whose trigger is the group's name.
 */
export function sqlSnippets({ naming, groups }: SchemaConfig, tables: readonly SnippetTable[]): readonly Snippet[] {
  const table = nameFields({ table: 1 }, { table: "name" });
  const pk = nameFields({ table: 1 });
  const fk = nameFields({ table: 1, column: 2 });
  const uq = nameFields({ table: 1, column: 2 });
  const check = nameFields({ table: 1, rule: 2 });
  const idx = nameFields({ table: 1, column: 2 });
  const columns = [...tables.flatMap(({ key }) => key), ...tables.flatMap((each) => each.columns)];
  const others = offered(
    3,
    tables.map(({ name }) => name),
    "other",
  );
  return [
    sql("Table", "table", `CREATE TABLE ${table.field("table")} (\n  \${2:id} \${3|bigint,uuid,integer,text|} NOT NULL,\n  $0\n  CONSTRAINT ${table.named(naming.pk)} PRIMARY KEY ($2)\n);`),
    sql("Primary key", "pk", `CONSTRAINT ${pk.named(naming.pk)} PRIMARY KEY (\${2:id})`),
    sql("Foreign key", "fk", `CONSTRAINT ${fk.named(naming.fk)} FOREIGN KEY (${fk.field("column")}) REFERENCES ${others} (${offered(4, columns, "id")}) ON DELETE \${5|NO ACTION,CASCADE,SET NULL,RESTRICT|}`),
    sql("Unique constraint", "uq", `CONSTRAINT ${uq.named(naming.unique)} UNIQUE (${uq.field("column")})`),
    sql("Check constraint", "check", `CONSTRAINT ${check.named(naming.check)} CHECK (\${3:condition})`),
    sql("Index", "idx", `CREATE INDEX ${idx.named(naming.index)} ON ${idx.field("table")} (${idx.field("column")});`),
    ...Object.entries(groups).map(([group, lines]) => sql(titled(group), group, lines.map(literal).join(",\n"))),
  ];
}

/** The snippets under the default convention with no note, which are the seven M18.2 shipped. */
export const builtinSnippets: readonly Snippet[] = sqlSnippets(defaultSchemaConfig, []);

const wordCharacter = /[\p{L}\p{N}_]/u;

function sameScope(a: SnippetScope, b: SnippetScope): boolean {
  return a === "prose" || b === "prose" ? a === b : a.fence === b.fence;
}

/**
 * The snippet whose trigger ends `lineBefore`, the line's text up to the caret, where a word
 * starts, among those of `scope`. The longest trigger wins, and of two equal ones the later in the
 * list, so a snippet added after the built-in ones replaces one that shares its trigger.
 */
export function triggered(snippets: readonly Snippet[], lineBefore: string, scope: SnippetScope): Snippet | null {
  let found: Snippet | null = null;
  for (const snippet of snippets) {
    const { trigger } = snippet;
    if (trigger === "" || !lineBefore.endsWith(trigger) || !sameScope(snippet.scope, scope)) continue;
    const before = lineBefore.at(-trigger.length - 1);
    if (before !== undefined && wordCharacter.test(before)) continue;
    if (found === null || trigger.length >= found.trigger.length) found = snippet;
  }
  return found;
}
