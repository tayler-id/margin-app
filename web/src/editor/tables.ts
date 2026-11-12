import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";

type Node = ReturnType<typeof syntaxTree>["topNode"];

/** One cell of a row: what to select on arriving in it, and where its space between the pipes ends. */
export interface Cell {
  readonly from: number;
  readonly to: number;
  readonly end: number;
}

/** A header or body row that has a cell. A line that is only a pipe has none, and the keys pass over it. */
export interface Row {
  readonly from: number;
  readonly to: number;
  readonly cells: readonly [Cell, ...Cell[]];
}

const lastOf = (cells: Row["cells"]): Cell => cells[cells.length - 1] ?? cells[0];

/** A pipe table: its header and body rows, and its line of dashes between them. */
export interface TableRows {
  readonly rows: readonly Row[];
  readonly dashes: { readonly from: number; readonly to: number };
  readonly from: number;
  /** Where the table ends: its last line with a pipe, which is its line of dashes when it has no body row yet. */
  readonly end: number;
}

/** The table the caret is in, and the caret's row and cell. */
export interface Place extends TableRows {
  readonly row: number;
  readonly cell: number;
  /** How many cells the header has, which is how many a new row gets. */
  readonly columns: number;
}

/**
 * A row's cells, from the pipes the parser found, so a pipe after a backslash stays in its cell.
 * A cell's text is selected without the spaces around it. An empty cell is a caret place, after
 * its first space when it has one.
 */
function cellsOf(state: EditorState, row: Node): Cell[] {
  const pipes: { from: number; to: number }[] = [];
  for (let child = row.firstChild; child; child = child.nextSibling) if (child.name === "TableDelimiter") pipes.push(child);
  const starts = [row.from, ...pipes.map((pipe) => pipe.to)];
  const ends = [...pipes.map((pipe) => pipe.from), row.to];
  const cells: Cell[] = [];
  for (const [at, start] of starts.entries()) {
    const end = ends[at] ?? start;
    const text = state.sliceDoc(start, end);
    const edge = at === 0 || at === starts.length - 1;
    // Before a first pipe and after a last one there is a cell only when something is written there.
    if (edge && text.trim() === "") continue;
    const lead = text.length - text.trimStart().length;
    cells.push(text.trim() === "" ? { from: start + Math.min(1, text.length), to: start + Math.min(1, text.length), end } : { from: start + lead, to: start + text.trimEnd().length, end });
  }
  return cells;
}

function tableNode(state: EditorState, pos: number): Node | null {
  const tree = ensureSyntaxTree(state, pos, 200) ?? syntaxTree(state);
  for (const side of [-1, 1] as const) {
    for (let node: Node | null = tree.resolveInner(pos, side); node; node = node.parent) if (node.name === "Table") return node;
  }
  return null;
}

/**
 * The table that holds `pos`, or null when there is none there or it has no line of dashes yet.
 *
 * The table ends above the first body line with no pipe (M19.F3). The parser reads such a line as
 * a row of one cell, and so does the preview in three profiles, but in the other two it draws a
 * paragraph, and it is nearly always a sentence someone wrote under a table with no blank line.
 * As a row, Delete Table Column erased it and a sort moved it between rows. So the keys and
 * commands leave it, and everything under it, alone.
 */
export function tableRowsAt(state: EditorState, pos: number): TableRows | null {
  const table = tableNode(state, pos);
  if (!table) return null;
  const rows: Row[] = [];
  let dashes: TableRows["dashes"] | undefined;
  let end = table.from;
  for (let child = table.firstChild; child; child = child.nextSibling) {
    const row = child.name === "TableHeader" || child.name === "TableRow";
    if (child.name === "TableRow" && !child.getChild("TableDelimiter")) break;
    if (child.name === "TableDelimiter") dashes = { from: child.from, to: child.to };
    // A table in a quote also holds each line's quote mark, which is no line of the table's.
    if (row || child.name === "TableDelimiter") end = child.to;
    if (!row) continue;
    const [first, ...rest] = cellsOf(state, child);
    if (first) rows.push({ from: child.from, to: child.to, cells: [first, ...rest] });
  }
  return dashes && pos <= end ? { rows, dashes, from: table.from, end } : null;
}

export function tableAt(state: EditorState): Place | null {
  const { from, to, head } = state.selection.main;
  const table = tableRowsAt(state, head);
  if (!table) return null;
  const row = table.rows.findIndex((each) => each.from <= from && to <= each.to);
  const cells = table.rows[row]?.cells;
  if (!cells) return null;
  const cell = cells.findIndex((each) => head <= each.end);
  return { ...table, row, cell: cell < 0 ? cells.length - 1 : cell, columns: table.rows[0]?.cells.length ?? cells.length };
}

/** Whether the selection sits in one header or body row of a pipe table, so Tab, ⇧Tab and Enter are the table's (M19.1). */
export function inTableRow(state: EditorState): boolean {
  return tableAt(state) !== null;
}

function select(view: EditorView, cell: Cell): boolean {
  view.dispatch(view.state.update({ selection: EditorSelection.range(cell.from, cell.to), scrollIntoView: true, userEvent: "select" }));
  return true;
}

/** What a line of the table starts with before its first cell: the indent and quote marks the table sits under. */
export function prefixOf(line: { text: string }): string {
  return /^[ \t>]*/.exec(line.text)?.[0] ?? "";
}

/**
 * Adds an empty row under the table's last line and puts the caret in its `column`. Only the new
 * line is written, so every other row keeps its bytes.
 */
function addRow(view: EditorView, place: Place, column: number): boolean {
  const { state } = view;
  const line = state.doc.lineAt(place.end);
  const prefix = prefixOf(line);
  const insert = `\n${prefix}| ${Array<string>(place.columns).fill("").join(" | ")} |`;
  // Each empty cell is two spaces between pipes, and the caret goes between them.
  const caret = line.to + 1 + prefix.length + 2 + Math.min(column, place.columns - 1) * 3;
  view.dispatch(state.update({ changes: { from: line.to, insert }, selection: EditorSelection.cursor(caret), scrollIntoView: true, userEvent: "input" }));
  return true;
}

/** Takes an empty last row away and leaves the caret on a blank line under the table, as Enter on an empty list item ends a list. */
function endTable(view: EditorView, row: Row): boolean {
  const { state } = view;
  const line = state.doc.lineAt(row.from);
  const prefix = prefixOf(line).trimEnd();
  view.dispatch(state.update({ changes: { from: line.from, to: line.to, insert: prefix }, selection: EditorSelection.cursor(line.from + prefix.length), scrollIntoView: true, userEvent: "delete" }));
  return true;
}

function step(by: 1 | -1): Command {
  return (view) => {
    const place = tableAt(view.state);
    if (!place) return false;
    const cell = place.rows[place.row]?.cells[place.cell + by];
    if (cell) return select(view, cell);
    const other = place.rows[place.row + by];
    if (!other) return by > 0 ? addRow(view, place, 0) : true;
    return select(view, by > 0 ? other.cells[0] : lastOf(other.cells));
  };
}

/** Tab in a table: the next cell, then the next row's first, and past the last cell a new row. */
export const nextCell = step(1);
/** ⇧Tab in a table: the cell before, then the row above's last. On the table's first cell it stays. */
export const prevCell = step(-1);

/**
 * Enter in a table: the same column one row down. In the last row it adds a row, and on a last
 * row that is empty it ends the table instead.
 */
export const enterInTable: Command = (view) => {
  const place = tableAt(view.state);
  if (!place) return false;
  const next = place.rows[place.row + 1];
  if (next) return select(view, next.cells[place.cell] ?? lastOf(next.cells));
  const row = place.rows[place.row];
  if (row && place.row > 0 && row.cells.every((cell) => cell.from === cell.to)) return endTable(view, row);
  return addRow(view, place, place.cell);
};
