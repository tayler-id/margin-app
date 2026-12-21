import type { Command, EditorView } from "@codemirror/view";
import type { SchemaReply } from "../bridge/protocol";
import { below } from "../ai/landing";
import { endProposal, growProposal, openProposal } from "../ai/proposal";
import { takeRun } from "../ai/run";
import { connectionOf } from "../flavors/front-matter";
import type { Dialect } from "../schema/dialects";
import { importedBlock } from "../schema/import";

export interface SchemaHost {
  schema(connection: string): Promise<SchemaReply>;
  /** The dialect the note is checked as, from its front matter or Settings. */
  dialectOf(note: string): Dialect;
  notice(text: string): void;
}

let host: SchemaHost | undefined;

export function connectSchema(next: SchemaHost): void {
  host = next;
}

/** Native's side of the schema commands, once the page has connected it. */
export const schemaHost = (): SchemaHost | undefined => host;

async function finish(view: EditorView, run: number, note: string, connection: string, on: SchemaHost): Promise<void> {
  const reply = await on.schema(connection).catch((): SchemaReply => ({ failure: "Margin could not read this schema." }));
  if (reply.failure !== undefined) return view.dispatch({ effects: endProposal.of({ run, finish: { kind: "failed", reason: reply.failure } }) });
  if (!reply.sql) return view.dispatch({ effects: endProposal.of({ run, finish: { kind: "failed", reason: "This database has no tables." } }) });
  view.dispatch({ effects: [growProposal.of({ run, text: importedBlock(reply.sql) }), endProposal.of({ run, finish: { kind: "done" } })] });
  if (reply.engine === "sqlite" && on.dialectOf(note).id !== "sqlite") on.notice("Add sql: sqlite to the front matter, so the check reads SQLite's types.");
  if (reply.engine === "mysql" && on.dialectOf(note).id !== "mysql") on.notice("Add sql: mysql to the front matter, so the check reads MySQL's types.");
}

/**
 * Proposes the note's connection's tables, constraints and indexes as one ` ```sql ` block below
 * the caret. Native reads them on a read-only open, and only Accept changes the note.
 */
export const importSchema: Command = (view: EditorView) => {
  const on = host;
  if (!on) return false;
  const note = view.state.doc.toString();
  const connection = connectionOf(note);
  if (!connection) {
    on.notice("Name a connection with connection: in this note's front matter.");
    return true;
  }
  const run = takeRun();
  view.dispatch({ effects: openProposal.of({ run, ...below(note, view.state.selection.main.head), fromConnection: connection }) });
  void finish(view, run, note, connection, on);
  return true;
};
