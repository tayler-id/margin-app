import { syntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState, type Extension, Prec, type Range, RangeSet, RangeValue, type TransactionSpec } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { type TableRows, tableRowsAt } from "./tables";

/**
 * M33.2: with Edit Without Marks on, a pipe table draws as a grid wherever the caret is. Each pipe
 * keeps its width and draws as a hairline, the header row is heavier, and the line of dashes folds
 * to a hairline. Everything of the table outside a cell's text is one atom, so the caret stands
 * only in cells. The table's keys, Tab, ⇧Tab and Enter, and its commands work as they do with it
 * off, and a typed pipe is written as \| so it stays in its cell. The file keeps every byte.
 */
export function tableAtoms(state: EditorState, table: TableRows): { from: number; to: number }[] {
  const cells = table.rows.flatMap((row) => row.cells);
  if (cells.length === 0) return [];
  const first = state.doc.lineAt(table.from);
  const last = state.doc.lineAt(table.end);
  const atoms: { from: number; to: number }[] = [];
  // The line breaks around the table belong to it, so the caret never stands before a row's first pipe or after its last.
  let at = first.number > 1 ? first.from - 1 : first.from;
  for (const cell of cells) {
    if (cell.from > at) atoms.push({ from: at, to: cell.from });
    at = cell.to;
  }
  const end = last.number < state.doc.lines ? last.to + 1 : last.to;
  if (end > at) atoms.push({ from: at, to: end });
  return atoms;
}

/** A pipe typed in a header or body row, written as \| so it stays text in its cell. */
export function pipeTyped(state: EditorState, from: number, to: number, text: string): TransactionSpec | null {
  if (text !== "|") return null;
  const table = tableRowsAt(state, from);
  if (!table?.rows.some((row) => row.from <= from && to <= row.to)) return null;
  // An odd run of backslashes before the caret ends in one that would escape the pipe's own
  // backslash, so it is escaped too and the cell keeps what was typed.
  const line = state.doc.lineAt(from);
  let slashes = 0;
  while (from - slashes > line.from && state.doc.sliceString(from - slashes - 1, from - slashes) === "\\") slashes += 1;
  const insert = slashes % 2 === 1 ? "\\\\|" : "\\|";
  return { changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: "input.type" };
}

/** The tables on screen, each once. */
function tablesOnScreen(view: EditorView): TableRows[] {
  const tables: TableRows[] = [];
  const seen = new Set<number>();
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name !== "Table") return true;
        if (!seen.has(node.from)) {
          seen.add(node.from);
          const table = tableRowsAt(view.state, node.from);
          if (table) tables.push(table);
        }
        return false;
      },
    });
  }
  return tables;
}

const pipe = Decoration.mark({ class: "cm-grid-pipe" });
const head = Decoration.line({ class: "cm-grid-head" });
const row = Decoration.line({ class: "cm-grid-row" });
const dashes = Decoration.line({ class: "cm-grid-dashes" });
const atom = new (class extends RangeValue {})();

class Grid {
  decorations: DecorationSet;
  atoms: RangeSet<RangeValue> = RangeSet.empty;

  constructor(view: EditorView) {
    this.decorations = this.build(view);
  }

  update(update: ViewUpdate) {
    if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) this.decorations = this.build(update.view);
  }

  private build(view: EditorView): DecorationSet {
    const { state } = view;
    const drawn: Range<Decoration>[] = [];
    const atoms: { from: number; to: number }[] = [];
    for (const table of tablesOnScreen(view)) {
      atoms.push(...tableAtoms(state, table));
      for (const [index, each] of table.rows.entries()) {
        drawn.push((index === 0 ? head : row).range(state.doc.lineAt(each.from).from));
        const text = state.sliceDoc(each.from, each.to);
        let escaped = false;
        for (let i = 0; i < text.length; i += 1) {
          if (text[i] === "|" && !escaped) drawn.push(pipe.range(each.from + i, each.from + i + 1));
          escaped = text[i] === "\\" && !escaped;
        }
      }
      drawn.push(dashes.range(state.doc.lineAt(table.dashes.from).from));
    }
    this.atoms = RangeSet.of(
      atoms.sort((a, b) => a.from - b.from).map(({ from, to }) => atom.range(from, to)),
      true,
    );
    return Decoration.set(drawn, true);
  }
}

const grid = ViewPlugin.fromClass(Grid, { decorations: (plugin) => plugin.decorations });

/** A caret put inside a table's atom, as a press down from the header row or a click on a pipe can, goes on the way it was going. */
const intoCells = EditorState.transactionFilter.of((transaction) => {
  const selection = transaction.selection;
  if (!selection || selection.ranges.length !== 1 || !selection.main.empty) return transaction;
  const at = selection.main.head;
  const table = tableRowsAt(transaction.state, at);
  if (!table) return transaction;
  const inside = tableAtoms(transaction.state, table).find(({ from, to }) => from < at && at < to);
  if (!inside) return transaction;
  const was = transaction.changes.mapPos(transaction.startState.selection.main.head);
  return [transaction, { selection: EditorSelection.cursor(at >= was ? inside.to : inside.from), sequential: true }];
});

/** Backspace at a cell's start, or Delete at its end, takes nothing, so no two cells merge and no pipe goes. */
export function cellEdge(forward: boolean): (view: EditorView) => boolean {
  return (view) => {
    const { selection } = view.state;
    if (selection.ranges.length !== 1 || !selection.main.empty) return false;
    const at = selection.main.head;
    const table = tableRowsAt(view.state, at);
    return table?.rows.some((row) => row.cells.some((cell) => (forward ? cell.to : cell.from) === at)) ?? false;
  };
}

export const tableGrid: Extension = [
  grid,
  // Above the editor's keys and Edit Without Marks' own Backspace, which would take an atom whole.
  Prec.highest(keymap.of([{ key: "Backspace", run: cellEdge(false) }, { key: "Delete", run: cellEdge(true) }])),
  intoCells,
  EditorView.atomicRanges.of((view) => view.plugin(grid)?.atoms ?? RangeSet.empty),
  EditorView.inputHandler.of((view, from, to, text) => {
    const spec = pipeTyped(view.state, from, to, text);
    if (spec) view.dispatch(spec);
    return spec !== null;
  }),
];
