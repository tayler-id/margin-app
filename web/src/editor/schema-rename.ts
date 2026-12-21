import type { Command } from "@codemirror/view";
import type { HeadingEdit } from "../bridge/protocol";
import { sqlOf } from "../flavors/front-matter";
import { describe, nameAt } from "../schema/names";
import { parseSchema } from "../schema/parse";
import { ownName, renamedKey } from "../schema/rename";
import { schemaFallback } from "./schema";

/** What a rename sends native: the note, which name, and its new one. */
export interface SchemaRename {
  readonly text: string;
  readonly kind: "table" | "column";
  /** The table's name as its definition writes it, with its schema and quotes. */
  readonly table: string;
  readonly from: string;
  readonly to: string;
}

/** What the page gives the command: a line for the user, the question over the panel, and the way to native. */
export interface SchemaRenameHost {
  notice(text: string): void;
  ask(question: string, filled: { kicker: string; text: string }, answer: (text: string) => void): void;
  rename(request: SchemaRename): Promise<readonly HeadingEdit[]>;
}

let host: SchemaRenameHost | undefined;

export function connectSchemaRename(to: SchemaRenameHost): void {
  host = to;
}

/**
 * Rename Table or Column… (M22.5), for the name the caret is on, at its definition or at any use
 * in the note that defines it. It asks for the new name with the old one filled in, refuses a name
 * the note's schema already has, and sends the rest to native, which shows how many references
 * other notes hold before it writes them. The open note's edits land as one step ⌘Z takes back.
 */
export const renameSchemaName: Command = (view) => {
  if (!host) return false;
  const to = host;
  const text = view.state.doc.toString();
  const model = parseSchema(text, sqlOf(text, schemaFallback(view.state)).dialect);
  const target = nameAt(model, view.state.selection.main.head)?.target;
  if (!target) {
    to.notice("Put the caret on a table's or a column's name in a sql block.");
    return true;
  }
  const { table } = target;
  const named = target.kind === "column" ? target.column : table;
  const tableText = text.slice(table.nameSpan.from, table.nameSpan.to);
  const from = text.slice(named.nameSpan.from, named.nameSpan.to);
  // The field holds the name alone, as SQL writes it. A schema before it stays where it is.
  to.ask(`New name for the ${target.kind} ${describe(target).title}`, { kicker: `Rename ${target.kind}`, text: ownName(from) }, (answer) => {
    const key = renamedKey(from, answer);
    // The same name spelled another way, such as USERS for users, respells it and takes no other's name.
    if (key === named.key && answer === ownName(from)) return;
    if (key !== named.key && target.kind === "table" && model.tables.has(key)) return to.notice(`This note already has a table named ${key}.`);
    if (key !== named.key && target.kind === "column" && table.columns.some((column) => column.key === key)) return to.notice(`${table.name} already has a column named ${key}.`);
    void to
      .rename({ text, kind: target.kind, table: tableText, from, to: answer })
      .catch((): readonly HeadingEdit[] => [])
      .then((edits) => {
        if (edits.length === 0) return;
        // Native's sheet is modal, but a reload of an outside edit can still change the note under it. Other notes may hold the new name by now, so this is said.
        if (view.state.doc.toString() !== text) return to.notice("This note changed meanwhile, so it was not renamed. Run the rename again.");
        view.dispatch({ changes: edits.map(({ from, to, insert }) => ({ from, to, insert })), userEvent: "input.rename" });
      });
  });
  return true;
};
