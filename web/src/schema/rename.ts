import { defaultDialect } from "./dialects";
import { lex, type Token } from "./lexer";
import { usesNamed } from "./names";
import type { NameKey } from "./model";
import { keyOf, parseSchema } from "./parse";

/** One note's share of a rename: the edits to make, in note offsets, and how many there are. */
export interface RenameEdits {
  readonly id: string;
  readonly changes: readonly { readonly from: number; readonly to: number; readonly insert: string }[];
  readonly count: number;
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

/** A new name as SQL takes it: one plain word bare, a name already in quotes as it is, and anything else in quotes. */
const written = (name: string): string => (/^[A-Za-z_][A-Za-z0-9_$]*$/.test(name) || /^"(?:[^"]|"")+"$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`);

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
  const insert = written(to);
  return notes.flatMap(({ id, text }): RenameEdits[] => {
    const changes = usesNamed(parseSchema(text, defaultDialect), tableKey, columnKey).map((span) => {
      // A reference may write a schema before the name. Only the name itself changes.
      const last = nameTokens(text.slice(span.from, span.to)).at(-1);
      return { from: span.from + (last?.from ?? 0), to: span.to, insert };
    });
    return changes.length === 0 ? [] : [{ id, changes, count: changes.length }];
  });
}
