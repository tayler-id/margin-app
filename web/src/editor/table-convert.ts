import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState, type Line } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { parseDelimited, printCsv, rowsOfTable, tableOf } from "../tables/csv";
import { tableRowsAt } from "./tables";

/** What the conversions need from the page: a line for the user when there is nothing to convert. */
export interface TableHost {
  notice(text: string): void;
}

let host: TableHost | undefined;

export function connectTables(next: TableHost): void {
  host = next;
}

/** Whole lines as a conversion reads them: their text without the quote marks and indent they sit under. */
interface Block {
  readonly from: number;
  readonly to: number;
  /** What each line after the first starts with, so the lines written back stay in the same quote or list item. */
  readonly prefix: string;
  readonly text: string;
}

/**
 * The lines from `start` to the end of `last`. Later lines sit under the same quote marks as the
 * first, and under spaces where the first has a list mark, so that much comes off each of them.
 * A line that has less of it, as a quote line with no space after its mark, loses what it has.
 */
function blockOf(state: EditorState, start: number, last: Line): Block {
  const first = state.doc.lineAt(start);
  const prefix = state.sliceDoc(first.from, start).replace(/[^ \t>]/g, " ");
  const lines = [state.sliceDoc(start, first.to)];
  for (let number = first.number + 1; number <= last.number; number += 1) {
    const { text } = state.doc.line(number);
    let shared = 0;
    while (shared < prefix.length && text[shared] === prefix[shared]) shared += 1;
    lines.push(text.slice(shared));
  }
  return { from: start, to: last.to, prefix, text: lines.join("\n") };
}

/** Where a line's own text starts: after the quote marks and list mark the parser found on it, and the spaces after them. */
function textStart(state: EditorState, line: Line): number {
  let start = line.from;
  (ensureSyntaxTree(state, line.to, 200) ?? syntaxTree(state)).iterate({
    from: line.from,
    to: line.to,
    enter: (node) => {
      if (node.name === "QuoteMark" || node.name === "ListMark") start = Math.max(start, node.to);
    },
  });
  return start + (/^ */.exec(state.sliceDoc(start, line.to))?.[0].length ?? 0);
}

/** A line with nothing on it but the indent and quote marks it sits under. */
const blank = (line: Line): boolean => /^[ \t>]*$/.test(line.text);

/**
 * The lines Convert CSV or TSV to Table reads: the selection's lines, or with no selection the
 * lines around the caret up to a blank line each way. Null with the caret on a blank line.
 */
function linesToConvert(state: EditorState): readonly [Line, Line] | null {
  const { doc } = state;
  const { from, to, empty } = state.selection.main;
  let first = doc.lineAt(from);
  // A selection that ends at a line's start took the line end before it, not that line.
  let last = doc.lineAt(!empty && doc.lineAt(to).from === to ? to - 1 : to);
  if (!empty) return [first, last];
  if (blank(first)) return null;
  while (first.number > 1 && !blank(doc.line(first.number - 1))) first = doc.line(first.number - 1);
  while (last.number < doc.lines && !blank(doc.line(last.number + 1))) last = doc.line(last.number + 1);
  return [first, last];
}

/** `text` with each line after the first under the block's prefix, so all of it stays in the block's quote or list item. */
const under = (block: Block, text: string): string => text.split("\n").join(`\n${block.prefix}`);

/** Makes the change in one transaction, so one undo takes it back, and selects what `select` finds in the note as it will be. */
function put(view: EditorView, changes: { from: number; to: number; insert: string }, select: (after: EditorState) => EditorSelection): boolean {
  const { state } = view;
  view.dispatch(state.update({ changes, selection: select(state.update({ changes }).state), scrollIntoView: true, userEvent: "input" }));
  return true;
}

/**
 * Convert CSV or TSV to Table (M19.3). The first row becomes the header, and the first header
 * cell is selected, as Tab selects a cell it arrives in. Text right above or below gets a blank
 * line between it and the table, which a table needs to be one.
 */
export const tableFromDelimited: Command = (view) => {
  const { state } = view;
  if (tableRowsAt(state, state.selection.main.head)) {
    host?.notice("The caret is in a table already.");
    return true;
  }
  const lines = linesToConvert(state);
  const block = lines && blockOf(state, textStart(state, lines[0]), lines[1]);
  const rows = block && parseDelimited(block.text);
  if (!lines || !block || !rows) {
    host?.notice("Margin needs a comma or a tab in the first line to make a table.");
    return true;
  }
  const [first, last] = lines;
  // A blank line in a quote is its marks alone, with no space after the last.
  const gap = block.prefix.trimEnd();
  // A first line with a list mark starts a block of its own, so only a line that continues the text above needs the gap.
  const above = first.number > 1 && !blank(state.doc.line(first.number - 1)) && state.sliceDoc(first.from, block.from) === block.prefix ? `${gap}\n${block.prefix}` : "";
  const below = last.number < state.doc.lines && !blank(state.doc.line(last.number + 1)) ? `\n${gap}` : "";
  const from = above === "" ? block.from : first.from;
  return put(view, { from, to: block.to, insert: `${above}${under(block, tableOf(rows))}${below}` }, (after) => {
    const cell = tableRowsAt(after, from + above.length)?.rows[0]?.cells[0];
    return cell ? EditorSelection.single(cell.from, cell.to) : EditorSelection.single(from + above.length);
  });
};

/**
 * Convert Table to CSV (M19.3), for the table the caret is in, its line of dashes included. The
 * CSV is selected, so ⌘C copies it and Convert CSV or TSV to Table turns it back.
 */
export const tableToCsv: Command = (view) => {
  const { state } = view;
  const table = tableRowsAt(state, state.selection.main.head);
  if (!table) return false;
  const block = blockOf(state, table.from, state.doc.lineAt(table.end));
  const rows = rowsOfTable(block.text);
  if (!rows) return false;
  const insert = under(block, printCsv(rows));
  return put(view, { from: block.from, to: block.to, insert }, () => EditorSelection.single(block.from, block.from + insert.length));
};
