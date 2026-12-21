import { EditorSelection, type EditorState, StateEffect, StateField } from "@codemirror/state";
import { type Command, EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { SchemaReply } from "../bridge/protocol";
import { connectionOf } from "../flavors/front-matter";
import { sqlBlocks } from "../schema/blocks";
import { compareSchemas } from "../schema/compare";
import { mysqlDialect } from "../schema/dialects";
import { importedBlock } from "../schema/import";
import { parseSchema } from "../schema/parse";
import { schemaHost } from "./import-schema";
import { type JumpRow, jumpListPanel } from "./list-panel";

interface Row extends JumpRow {
  /** Where the difference sits in the note, kept in step with edits. Absent for a table only the server has. */
  place?: { from: number; to: number };
}

interface Compared {
  connection: string;
  rows: readonly Row[];
}

const setComparison = StateEffect.define<Compared | null>();

const comparisonField = StateField.define<Compared | null>({
  create: () => null,
  update(value, transaction) {
    let next = value;
    if (next && transaction.docChanged) {
      const { changes } = transaction;
      next = { ...next, rows: next.rows.map((row) => (row.place ? { ...row, place: { from: changes.mapPos(row.place.from, 1), to: changes.mapPos(row.place.to, -1) } } : row)) };
    }
    for (const effect of transaction.effects) if (effect.is(setComparison)) next = effect.value;
    return next;
  },
  provide: (field) => showPanel.from(field, (open) => (open ? createList : null)),
});

function close(view: EditorView): void {
  view.dispatch({ effects: setComparison.of(null) });
  view.focus();
}

function createList(view: EditorView): Panel {
  const connection = view.state.field(comparisonField)?.connection ?? "";
  return jumpListPanel<Row>(view, {
    placeholder: "Filter differences",
    label: `Compared with ${connection}`,
    rows: (state: EditorState) => state.field(comparisonField)?.rows ?? [],
    none: `No differences from ${connection}`,
    noMatch: "No matching differences",
    jump: ({ place }) => {
      if (!place) return;
      view.dispatch({ selection: EditorSelection.range(place.from, place.to), effects: [setComparison.of(null), EditorView.scrollIntoView(place.from, { y: "center" })] });
      view.focus();
    },
    close: () => close(view),
  });
}

export const comparison = [comparisonField];

async function compare(view: EditorView, connection: string): Promise<void> {
  const on = schemaHost();
  if (!on) return;
  const reply = await on.schema(connection).catch((): SchemaReply => ({ failure: "Margin could not read this schema." }));
  if (reply.failure !== undefined) return on.notice(reply.failure);
  // Read the note after the reply, as the user may have typed while the server answered.
  const note = view.state.doc.toString();
  const dialect = on.dialectOf(note);
  // A MySQL server's SHOW CREATE TABLE holds its keys inside each table, which only a MySQL reading takes as indexes (M51.2).
  const server = reply.engine === "mysql" ? mysqlDialect : dialect;
  if (reply.engine === "mysql" && dialect.id !== "mysql") on.notice("Add sql: mysql to the front matter, so the check reads MySQL's types.");
  const { findings, serverOnly } = compareSchemas(parseSchema(note, dialect), parseSchema(importedBlock(reply.sql ?? ""), server), connection);
  const rows: Row[] = [
    ...findings.map(({ rule, title, explanation, span }) => ({ text: title, kicker: rule === "server-type" ? "Type" : "Missing", detail: explanation, place: { from: span.from, to: span.to } })),
    ...serverOnly.map((table) => ({ text: `${table} is only on ${connection}`, kicker: "Only on the server", detail: "The note does not name this table." })),
  ];
  view.dispatch({ effects: setComparison.of({ connection, rows }) });
  getPanel(view, createList)?.dom.querySelector("input")?.focus();
}

/** Lists what differs between the note's schema and the one its connection's server holds (M27.11). */
export const compareWithDatabase: Command = (view: EditorView) => {
  const on = schemaHost();
  if (!on) return false;
  const note = view.state.doc.toString();
  const connection = connectionOf(note);
  if (!connection) on.notice("Name a connection with connection: in this note's front matter.");
  else if (sqlBlocks(note).length === 0) on.notice("This note has no sql block to compare.");
  else void compare(view, connection);
  return true;
};
