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

/**
 * The snippets Margin ships (M18.2), all for a ` ```sql ` block. A constraint's name follows
 * `pk_{table}`, `fk_{table}_{column}`, `uq_{table}_{column}`, `ck_{table}_{rule}` and
 * `idx_{table}_{column}`, and it is linked to the fields it is made of.
 */
export const builtinSnippets: readonly Snippet[] = [
  sql("Table", "table", "CREATE TABLE ${1:name} (\n  ${2:id} ${3|bigint,uuid,integer,text|} NOT NULL,\n  $0\n  CONSTRAINT pk_$1 PRIMARY KEY ($2)\n);"),
  sql("Primary key", "pk", "CONSTRAINT pk_${1:table} PRIMARY KEY (${2:id})"),
  sql("Foreign key", "fk", "CONSTRAINT fk_${1:table}_${2:column} FOREIGN KEY ($2) REFERENCES ${3:other} (${4:id}) ON DELETE ${5|NO ACTION,CASCADE,SET NULL,RESTRICT|}"),
  sql("Unique constraint", "uq", "CONSTRAINT uq_${1:table}_${2:column} UNIQUE ($2)"),
  sql("Check constraint", "check", "CONSTRAINT ck_${1:table}_${2:rule} CHECK (${3:condition})"),
  sql("Index", "idx", "CREATE INDEX idx_${1:table}_${2:column} ON $1 ($2);"),
  sql("Audit columns", "audit", "created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,\nupdated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP"),
];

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
