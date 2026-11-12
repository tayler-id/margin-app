import { type ChangeSpec, EditorSelection, type EditorState } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { type Align, alignOf, changeColumn, type ColumnChange, columnsOf, printDashes, printRow, sortedOrder } from "../tables/model";
import { tableFromDelimited, tableToCsv } from "./table-convert";
import { type Cell, type Place, prefixOf, type Row, tableAt, tableRowsAt } from "./tables";

/** Which cell the caret goes to once the table has changed, by row and column. Past either end it takes the last. */
interface Target {
  readonly row: number;
  readonly column: number;
}

function cellAt(rows: readonly Row[], { row, column }: Target): Cell | undefined {
  const cells = rows[Math.min(row, rows.length - 1)]?.cells;
  return cells?.[Math.min(column, cells.length - 1)];
}

/**
 * Makes the change in one transaction, so one undo takes it back, and selects the target cell.
 * The cell is looked up in the text as it will be, since a rewritten row has new offsets.
 */
function change(view: EditorView, place: Place, changes: ChangeSpec, target: Target): boolean {
  const { state } = view;
  const after = state.update({ changes });
  const cell = cellAt(tableRowsAt(after.state, after.changes.mapPos(place.from, 1))?.rows ?? [], target);
  view.dispatch(state.update({ changes, ...(cell ? { selection: EditorSelection.range(cell.from, cell.to) } : {}), scrollIntoView: true, userEvent: "input" }));
  return true;
}

const textOf = (state: EditorState, row: { from: number; to: number }): string => state.sliceDoc(row.from, row.to);

/** An empty row for this table, after the indent and quote marks its lines start with. */
function emptyLine(state: EditorState, place: Place): string {
  return prefixOf(state.doc.lineAt(place.end)) + printRow(Array<string>(place.columns).fill(""));
}

/** The line a new row goes under: the caret's row, or the line of dashes when the caret is in the header. */
function lineUnder(state: EditorState, place: Place): { to: number } {
  return state.doc.lineAt(place.row === 0 ? place.dashes.from : (place.rows[place.row]?.from ?? place.end));
}

type TableCommand = (view: EditorView, place: Place) => boolean;

/** A command that passes on outside a table. Inside one it keeps the key even when it has nothing to do, as at a table's edge. */
const inTable =
  (run: TableCommand): Command =>
  (view) => {
    const place = tableAt(view.state);
    return place !== null && (run(view, place), true);
  };

const insertRow = (above: boolean): TableCommand => (view, place) => {
  const { state } = view;
  if (above && place.row === 0) return false;
  const row = place.rows[place.row];
  if (!row) return false;
  const line = state.doc.lineAt(row.from);
  const changes = above ? { from: line.from, insert: `${emptyLine(state, place)}\n` } : { from: lineUnder(state, place).to, insert: `\n${emptyLine(state, place)}` };
  return change(view, place, changes, { row: above ? place.row : place.row + 1, column: place.cell });
};

const deleteRow: TableCommand = (view, place) => {
  const { state } = view;
  const row = place.rows[place.row];
  if (place.row === 0 || !row) return false;
  const line = state.doc.lineAt(row.from);
  // The line goes with the line end before it. A body row always has a line above, the line of dashes at least.
  return change(view, place, { from: line.from - 1, to: line.to }, { row: place.row, column: place.cell });
};

const duplicateRow: TableCommand = (view, place) => {
  const { state } = view;
  const row = place.rows[place.row];
  if (!row) return false;
  return change(view, place, { from: lineUnder(state, place).to, insert: `\n${state.doc.lineAt(row.from).text}` }, { row: place.row + 1, column: place.cell });
};

const moveRow = (by: 1 | -1): TableCommand => (view, place) => {
  const { state } = view;
  const [row, other] = [place.rows[place.row], place.rows[place.row + by]];
  // The header stays the header, so the first body row has nothing to move above.
  if (!row || !other || place.row === 0 || place.row + by === 0) return false;
  const changes = [
    { from: row.from, to: row.to, insert: textOf(state, other) },
    { from: other.from, to: other.to, insert: textOf(state, row) },
  ];
  return change(view, place, changes, { row: place.row + by, column: place.cell });
};

/** How wide the table is: its header's cells, or a longer row's. */
const widthOf = (place: Place): number => Math.max(place.columns, ...place.rows.map((row) => row.cells.length));

function alignment(state: EditorState, place: Place): Align[] {
  const cells = textOf(state, place.dashes)
    .split("|")
    .map((cell) => cell.trim())
    .filter((cell) => cell !== "");
  return [...cells.map(alignOf), ...Array<Align>(Math.max(0, widthOf(place) - cells.length)).fill("none")];
}

/** Rewrites every row and the line of dashes with one change to the columns, each printed as Margin prints a row. */
function changeColumns(view: EditorView, place: Place, columns: ColumnChange, column: number): boolean {
  const { state } = view;
  const width = widthOf(place);
  const rows = place.rows.map((row) => {
    const cells = columnsOf(
      row.cells.map((cell) => state.sliceDoc(cell.from, cell.to)),
      width,
    );
    return { from: row.from, to: row.to, insert: printRow(changeColumn(cells, columns, "")) };
  });
  const dashes = { from: place.dashes.from, to: place.dashes.to, insert: printDashes(changeColumn(alignment(state, place), columns, "none")) };
  return change(view, place, [...rows, dashes], { row: place.row, column });
}

const insertColumn = (right: boolean): TableCommand => (view, place) => changeColumns(view, place, { insert: place.cell + (right ? 1 : 0) }, place.cell + (right ? 1 : 0));

const deleteColumn: TableCommand = (view, place) => widthOf(place) > 1 && changeColumns(view, place, { remove: place.cell }, place.cell);

const duplicateColumn: TableCommand = (view, place) => changeColumns(view, place, { copy: place.cell }, place.cell + 1);

const moveColumn = (by: 1 | -1): TableCommand => (view, place) => {
  const to = place.cell + by;
  return to >= 0 && to < widthOf(place) && changeColumns(view, place, { move: place.cell, to }, to);
};

const align = (to: Align): TableCommand => (view, place) => {
  const next = alignment(view.state, place).map((each, at) => (at === place.cell ? to : each));
  return change(view, place, { from: place.dashes.from, to: place.dashes.to, insert: printDashes(next) }, { row: place.row, column: place.cell });
};

const sort = (descending: boolean): TableCommand => (view, place) => {
  const { state } = view;
  const body = place.rows.slice(1);
  const order = sortedOrder(
    body.map((row) => {
      const cell = row.cells[place.cell];
      return cell ? state.sliceDoc(cell.from, cell.to) : "";
    }),
    descending,
  );
  // Each place takes the text of the row that sorts into it. A row that stays put is not written.
  const changes = body.flatMap((row, at) => {
    const from = body[order[at] ?? at];
    return from && from !== row ? [{ from: row.from, to: row.to, insert: textOf(state, from) }] : [];
  });
  if (changes.length === 0) return false;
  return change(view, place, changes, { row: place.row === 0 ? 0 : order.indexOf(place.row - 1) + 1, column: place.cell });
};

/**
 * The table commands (M19.2), by command id. A row command moves whole lines, so every row keeps
 * its bytes. A column command rewrites each row. Each is one transaction and so one step of undo.
 * The last two (M19.3) turn a table into CSV and comma-separated or tab-separated lines into a table.
 */
export const tableCommands: Readonly<Record<string, Command>> = {
  "table.insertRowAbove": inTable(insertRow(true)),
  "table.insertRowBelow": inTable(insertRow(false)),
  "table.deleteRow": inTable(deleteRow),
  "table.duplicateRow": inTable(duplicateRow),
  "table.moveRowUp": inTable(moveRow(-1)),
  "table.moveRowDown": inTable(moveRow(1)),
  "table.insertColumnLeft": inTable(insertColumn(false)),
  "table.insertColumnRight": inTable(insertColumn(true)),
  "table.deleteColumn": inTable(deleteColumn),
  "table.duplicateColumn": inTable(duplicateColumn),
  "table.moveColumnLeft": inTable(moveColumn(-1)),
  "table.moveColumnRight": inTable(moveColumn(1)),
  "table.alignLeft": inTable(align("left")),
  "table.alignCenter": inTable(align("center")),
  "table.alignRight": inTable(align("right")),
  "table.alignNone": inTable(align("none")),
  "table.sortAscending": inTable(sort(false)),
  "table.sortDescending": inTable(sort(true)),
  "table.toCsv": tableToCsv,
  "table.fromDelimited": tableFromDelimited,
};
