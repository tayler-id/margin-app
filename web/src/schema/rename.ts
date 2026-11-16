import { readable } from "./blocks";
import { defaultDialect } from "./dialects";
import { lex, type Token } from "./lexer";
import { useSpans, usesNamed } from "./names";
import type { NameKey, SchemaModel, Span } from "./model";
import { keyOf, parseSchema } from "./parse";
import reserved from "./reserved.json";

/** The words PostgreSQL reserves, as `make pg-keywords` read them from its own pg_get_keywords(). */
const reservedWords: ReadonlySet<string> = new Set(reserved.words);

/** One note's share of a rename: the edits to make, in note offsets, and how many there are. */
export interface RenameEdits {
  readonly id: string;
  readonly changes: readonly { readonly from: number; readonly to: number; readonly insert: string }[];
  readonly count: number;
  /** The note's schema already has the new name, so native leaves it as it is (M22-P2.7). */
  readonly clash?: true;
}

/** The reply to native's planSchemaRename: each note's edits. */
export interface SchemaRenamePlan {
  readonly edits: readonly RenameEdits[];
}

export interface RenameRequest {
  readonly kind: "table" | "column";
  /** The table's name as its definition writes it. For a table this is the name being changed. */
  readonly table: string;
  readonly from: string;
  readonly to: string;
  readonly notes: readonly { readonly id: string; readonly text: string }[];
}

const nameTokens = (text: string): Token[] => lex(text).filter((token) => token.kind === "word" || token.kind === "quoted");

/** A new name as SQL takes it: one plain word bare unless PostgreSQL reserves it, a name already in quotes as it is, and anything else in quotes. */
const written = (name: string): string =>
  (/^[A-Za-z_][A-Za-z0-9_$]*$/.test(name) && !reservedWords.has(name.toLowerCase())) || /^"(?:[^"]|"")+"$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`;

/**
 * Where a column's name stands in a CHECK, a default, a generated column or an index's expression,
 * which M20's reader keeps as text: a word of the column's name in the table's own statements and
 * its index expressions, past every name the reader took and every type (M24.393).
 */
function expressionUses(text: string, model: SchemaModel, table: NameKey, column: NameKey): Span[] {
  const taken = useSpans(model);
  const found: Span[] = [];
  for (const one of model.statements) {
    const spans = one.kind === "table" && one.table.key === table ? [one.span] : one.kind === "alter" && one.table.key === table ? [one.span] : one.kind === "index" && one.index.table.key === table ? one.index.parts.filter((part) => !part.column).map((part) => part.span) : [];
    const types = one.kind === "table" ? one.table.columns.map((each) => each.typeSpan) : one.kind === "alter" ? one.columns.map((each) => each.typeSpan) : [];
    for (const span of spans) {
      for (const token of lex(text, span.from, span.to)) {
        if (token.kind !== "word" && token.kind !== "quoted") continue;
        if (keyOf([token]) !== column) continue;
        if (taken.some((use) => use.from < token.to && token.from < use.to) || types.some((type) => type.from <= token.from && token.to <= type.to)) continue;
        found.push({ from: token.from, to: token.to });
      }
    }
  }
  return found;
}

/** A name alone, as SQL writes it, without the schema its definition may write before it. */
export function ownName(name: string): string {
  const last = nameTokens(name).at(-1);
  return last ? name.slice(last.from, last.to) : name;
}

/** What `name` folds to once its own part is the typed `to`, under the schema it had, so a name already taken can be told before anything changes. */
export function renamedKey(name: string, to: string): NameKey {
  return keyOf([...nameTokens(name).slice(0, -1), ...nameTokens(written(to))]);
}

/**
 * The edits that rename a table, or one of a table's columns, in every note given (M22.5). Only
 * what M20's reader takes for that name in a sql block changes: its definition, a reference, an
 * index's table and columns, a key's columns and an ALTER TABLE. Prose, other code and a query
 * are left as they are. A note with nothing to change is left out of the answer.
 */
export function planSchemaRename({ kind, table, from, to, notes }: RenameRequest): RenameEdits[] {
  // Names are matched as SQL folds them, so USERS and public.users are users, and "Users" is not.
  const tableKey = keyOf(nameTokens(table));
  const columnKey = kind === "column" ? keyOf(nameTokens(from)) : undefined;
  const newKey = kind === "table" ? renamedKey(table, to) : renamedKey(from, to);
  return notes.flatMap(({ id, text }): RenameEdits[] => {
    const model = parseSchema(text, defaultDialect);
    const clash = kind === "table" ? model.tables.has(newKey) : (model.tables.get(tableKey)?.columns.some(({ key }) => key === newKey) ?? false);
    // A name in backticks keeps its backticks, as MySQL wrote it.
    const insertAt = (from: number) => (text[from] === "`" ? `\`${to.replaceAll("`", "``")}\`` : written(to));
    const named = usesNamed(model, tableKey, columnKey).map((span) => {
      // A reference may write a schema before the name. Only the name itself changes.
      const last = nameTokens(text.slice(span.from, span.to)).at(-1);
      const from = span.from + (last?.from ?? 0);
      return { from, to: span.to, insert: insertAt(from) };
    });
    const inExpressions = columnKey === undefined ? [] : expressionUses(readable(text), model, tableKey, columnKey).map(({ from, to }) => ({ from, to, insert: insertAt(from) }));
    const changes = [...named, ...inExpressions].sort((one, other) => one.from - other.from);
    return changes.length === 0 ? [] : [{ id, changes, count: changes.length, ...(clash ? { clash: true as const } : {}) }];
  });
}
