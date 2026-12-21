import type { Command } from "@codemirror/view";
import { copiedDescription, dbmlOf, type Described, dictionaryOf } from "../schema/describe";
import { type Dialect, dialectName } from "../schema/dialects";
import { copiedSchema, type Target, targetNames, translateSchema } from "../schema/translate";

/** What the page gives the copy commands: the clipboard, a way to say what happened, and the note's dialect. */
export interface SchemaCopyHost {
  copy(text: string): void;
  notice(text: string): void;
  dialectOf(note: string): Dialect;
}

let host: SchemaCopyHost | undefined;

export function connectSchemaCopy(to: SchemaCopyHost): void {
  host = to;
}

/**
 * Writes the note's schema for `target` and puts it on the clipboard, with what was lost listed
 * at its top as comments, so the list goes wherever the SQL is pasted. The toast says how much
 * that was. A note that holds no table, or whose SQL is not PostgreSQL, copies nothing.
 */
const copyFor =
  (target: Target): Command =>
  (view) => {
    if (!host) return false;
    const note = view.state.doc.toString();
    const dialect = host.dialectOf(note);
    if (dialect.id !== "postgresql") {
      host.notice(`Margin copies from PostgreSQL, and this note's SQL is ${dialectName(dialect)}.`);
      return true;
    }
    const made = translateSchema(note, target);
    if (!made) {
      host.notice("This note has no table to copy.");
      return true;
    }
    host.copy(copiedSchema(made, target));
    const count = made.losses.length;
    const name = targetNames[target];
    host.notice(count === 0 ? `Copied for ${name}. Nothing was lost.` : `Copied for ${name}. ${count} ${count === 1 ? "thing changed or was" : "things changed or were"} left out, and the copy lists ${count === 1 ? "it" : "them"} at its top.`);
    return true;
  };

/** Copy as SQLite and Copy as MySQL (M22.3). */
export const copyAsSQLite = copyFor("sqlite");
export const copyAsMySQL = copyFor("mysql");

/**
 * Copies the note's schema as DBML or as a data dictionary, with what was left out in the
 * format's own comments at the top. Neither depends on the note's dialect.
 */
const describeAs =
  (format: "dbml" | "dictionary", make: (note: string) => Described | null, name: string, changes: boolean): Command =>
  (view) => {
    if (!host) return false;
    const made = make(view.state.doc.toString());
    if (!made) {
      host.notice("This note has no table to copy.");
      return true;
    }
    host.copy(copiedDescription(made, format));
    const count = made.left.length;
    const lost = count === 1 ? `1 thing ${changes ? "changed or was" : "was"}` : `${count} things ${changes ? "changed or were" : "were"}`;
    host.notice(count === 0 ? `Copied as ${name}. Nothing was left out.` : `Copied as ${name}. ${lost} left out, and the copy lists ${count === 1 ? "it" : "them"} at its top.`);
    return true;
  };

/** Copy as DBML and Copy as Data Dictionary (M22.4). DBML changes some things to fit, and a dictionary only leaves things out. */
export const copyAsDBML = describeAs("dbml", dbmlOf, "DBML", true);
export const copyAsDictionary = describeAs("dictionary", dictionaryOf, "a data dictionary", false);
