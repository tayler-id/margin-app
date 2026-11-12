import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { printCsv, rowsOfTable, tableOf, textOf } from "../tables/csv";
import { randomRows, seeded } from "../tables/random-rows";
import { editorLanguage } from "./syntax";
import { tableCommands } from "./table-commands";
import { connectTables } from "./table-convert";
import { tableRowsAt } from "./tables";

let notices: string[] = [];
beforeEach(() => {
  notices = [];
  connectTables({ notice: (text) => notices.push(text) });
});

/** A note with the caret at its one `§`, or the selection between its two. */
function stateOf(before: string): EditorState {
  const parts = before.split("§");
  if (parts.length !== 2 && parts.length !== 3) throw new Error(`one caret or two selection ends in ${JSON.stringify(before)}`);
  const anchor = (parts[0] ?? "").length;
  const head = parts.length === 3 ? anchor + (parts[1] ?? "").length : anchor;
  return EditorState.create({ doc: parts.join(""), selection: EditorSelection.range(anchor, head), extensions: [editorLanguage("all")] });
}

function apply(name: string, from: EditorState): { took: boolean; state: EditorState } {
  const command: Command | undefined = tableCommands[name];
  if (!command) throw new Error(`no command ${name}`);
  let state = from;
  const took = command({ state, dispatch: (tr: Transaction) => (state = tr.state) } as unknown as EditorView);
  return { took, state };
}

/** Runs the command on `before`, and gives the note with `[` `]` around the selection or `§` at a caret. */
function run(name: string, before: string): { took: boolean; text: string } {
  const { took, state } = apply(name, stateOf(before));
  const { from, to } = state.selection.main;
  const text = state.doc.toString();
  return { took, text: from === to ? `${text.slice(0, from)}§${text.slice(from)}` : `${text.slice(0, from)}[${text.slice(from, to)}]${text.slice(to)}` };
}

const toTable = "table.fromDelimited";
const toCsv = "table.toCsv";
const needsMark = "Margin needs a comma or a tab in the first line to make a table.";
const openQuote = "A quoted field does not close in these lines. Select through its closing quote.";

test("the lines around the caret, up to a blank line each way, become a table with its first header cell selected", () => {
  expect(run(toTable, "intro\n\nName,Qty\napp§les,3\n\nafter")).toEqual({ took: true, text: "intro\n\n| [Name] | Qty |\n| --- | --- |\n| apples | 3 |\n\nafter" });
  expect(notices).toEqual([]);
});

test("tab-separated lines become a table, with a pipe and a backtick escaped", () => {
  expect(run(toTable, "a|b\t`c`\n§d\te")).toEqual({ took: true, text: "| [a\\|b] | \\`c\\` |\n| --- | --- |\n| d | e |" });
  // A first line that starts with a tab has an empty first cell, which stays.
  expect(run(toTable, "\tQ1\nRent§\t5")).toEqual({ took: true, text: "| § | Q1 |\n| --- | --- |\n| Rent | 5 |" });
});

test("a selection converts its own lines only, and the table gets a blank line from text right above or below it", () => {
  const table = "| [a] | b |\n| --- | --- |\n| c | d |";
  // The selection ends at the start of the line after, which is not one of its lines.
  expect(run(toTable, "intro\n§a,b\nc,d\n§after")).toEqual({ took: true, text: `intro\n\n${table}\n\nafter` });
  expect(run(toTable, "x,y\na§,b\nc§,d\ne,f")).toEqual({ took: true, text: `x,y\n\n${table}\n\ne,f` });
  expect(run(toTable, "§a,b\nc,d§")).toEqual({ took: true, text: table });
});

test("a table made in a quote or a list item stays in it", () => {
  expect(run(toTable, "> a,b\n> c,§d")).toEqual({ took: true, text: "> | [a] | b |\n> | --- | --- |\n> | c | d |" });
  expect(run(toTable, "- a,b\n  c§,d")).toEqual({ took: true, text: "- | [a] | b |\n  | --- | --- |\n  | c | d |" });
  expect(run(toTable, "> intro\n> §a,b\n> c,d§\n> after")).toEqual({ took: true, text: "> intro\n>\n> | [a] | b |\n> | --- | --- |\n> | c | d |\n>\n> after" });
  // A quote line with no space after its mark loses the mark alone.
  expect(run(toTable, "> a,b\n>c,§d")).toEqual({ took: true, text: "> | [a] | b |\n> | --- | --- |\n> | c | d |" });
  // In a quote a blank line is a line of marks, and it ends the lines around the caret as an empty one does.
  expect(run(toTable, "> intro\n>\n> a,b\n> c§,d\n>\n> after")).toEqual({ took: true, text: "> intro\n>\n> | [a] | b |\n> | --- | --- |\n> | c | d |\n>\n> after" });
  // A list mark starts a block of its own, so the item above needs no blank line, and the mark stays.
  expect(run(toTable, "- one\n§- a,b\n  c,d§")).toEqual({ took: true, text: "- one\n- | [a] | b |\n  | --- | --- |\n  | c | d |" });
});

test("with no selection the lines stay inside the caret's list item, and the items around it keep their lines", () => {
  expect(run(toTable, "- a,1\n- b§,2\n- c,3")).toEqual({ took: true, text: "- a,1\n- | [b] | 2 |\n  | --- | --- |\n- c,3" });
  expect(run(toTable, "- x\n- a,1\n  b§,2\n- c,3")).toEqual({ took: true, text: "- x\n- | [a] | 1 |\n  | --- | --- |\n  | b | 2 |\n- c,3" });
  // Lines above a list stop at its first item, which keeps its line and gets no blank line.
  expect(run(toTable, "a,b\nc§,d\n- item")).toEqual({ took: true, text: "| [a] | b |\n| --- | --- |\n| c | d |\n- item" });
});

test("a heading is a block of its own, so CSV right under one converts and CSV right above one stops there", () => {
  expect(run(toTable, "## Budget\nitem,cost\nrent§,1200")).toEqual({ took: true, text: "## Budget\n| [item] | cost |\n| --- | --- |\n| rent | 1200 |" });
  expect(run(toTable, "a,b\nc§,d\n## Next")).toEqual({ took: true, text: "| [a] | b |\n| --- | --- |\n| c | d |\n## Next" });
  // On the heading's own line, that line is all the command takes.
  expect(run(toTable, "intro\n# a§,b\nc,d")).toEqual({ took: true, text: "intro\n\n| [# a] | b |\n| --- | --- |\n\nc,d" });
  expect(notices).toEqual([]);
});

test("lines that end inside a quoted field are left as they are, and the user is told to select through its end", () => {
  const cut = 'a§,b\n"x\n\ny",z';
  expect(run(toTable, cut)).toEqual({ took: true, text: cut });
  expect(run(toTable, '§a,b\n"x§\n\ny",z')).toEqual({ took: true, text: '[a,b\n"x]\n\ny",z' });
  expect(notices).toEqual([openQuote, openQuote]);
  // With all of the field's lines selected, the same text converts.
  expect(run(toTable, '§a,b\n"x\n\ny",z§')).toEqual({ took: true, text: "| [a] | b |\n| --- | --- |\n| x<br><br>y | z |" });
});

test("a line with no pipe right under a table is not one of its rows, so it is not in the CSV", () => {
  expect(run(toCsv, "| a | b |\n| --- | --- |\n| §1 | 2 |\ntext after")).toEqual({ took: true, text: "[a,b\n1,2]\ntext after" });
  expect(run(toCsv, "> | a | b |\n> | --- | --- |\n> | §1 | 2 |\n> text after")).toEqual({ took: true, text: "> [a,b\n> 1,2]\n> text after" });
  // The caret on that line is not in the table, so the other command does not say it is.
  const onText = "| a | b |\n| --- | --- |\n| 1 | 2 |\ntext§ after";
  expect(run(toTable, onText)).toEqual({ took: true, text: onText });
  expect(notices).toEqual([needsMark]);
});

test("a table of one column makes CSV with no comma, which does not convert back", () => {
  expect(run(toCsv, "| a |\n| --- |\n| 1§ |")).toEqual({ took: true, text: "[a\n1]" });
  expect(run(toTable, "§a\n1§")).toEqual({ took: true, text: "[a\n1]" });
  expect(notices).toEqual([needsMark]);
});

test("where the lines written are not read as a table, as in a code block, the caret goes to their start", () => {
  expect(run(toTable, "```\n§a,b\nc,d§\n```")).toEqual({ took: true, text: "```\n\n§| a | b |\n| --- | --- |\n| c | d |\n\n```" });
});

test("text with no comma or tab in its first line stays as it is, and the user is told why", () => {
  expect(run(toTable, "just a sen§tence")).toEqual({ took: true, text: "just a sen§tence" });
  // On a blank line the caret is in no block, even with lines that would convert on both sides.
  expect(run(toTable, "a,b\n§\nc,d")).toEqual({ took: true, text: "a,b\n§\nc,d" });
  expect(run(toTable, "Title\na,b§")).toEqual({ took: true, text: "Title\na,b§" });
  expect(notices).toEqual([needsMark, needsMark, needsMark]);
});

test("with the caret in a table, converting to a table leaves the table alone and says so", () => {
  const table = "| a, b | c |\n| --- | --- |\n| d§ | e |";
  const onDashes = "| a, b | c |\n| -§-- | --- |\n| d | e |";
  expect(run(toTable, table)).toEqual({ took: true, text: table });
  expect(run(toTable, onDashes)).toEqual({ took: true, text: onDashes });
  expect(notices).toEqual(["The caret is in a table already.", "The caret is in a table already."]);
});

test("the table at the caret becomes CSV, which is selected", () => {
  expect(run(toCsv, "|Name|  Qty  |\n|:--|--:|\n|  app§les|3 |\n| a\\|b | x, y |")).toEqual({ took: true, text: '[Name,Qty\napples,3\na|b,"x, y"]' });
  expect(run(toCsv, "before\n\n| a | b |\n| -§-- | --- |\n| c | d |\n\nafter")).toEqual({ took: true, text: "before\n\n[a,b\nc,d]\n\nafter" });
  expect(run(toCsv, "| a | b |\n| --- | --- |\n| one<br>two§ | \\`x\\` |")).toEqual({ took: true, text: '[a,b\n"one\ntwo",`x`]' });
  // Rows with no pipe at either end, the last cell ending in an escaped pipe.
  expect(run(toCsv, "a | b\\|\n--- | ---\nc§ | d\\|")).toEqual({ took: true, text: "[a,b|\nc,d|]" });
});

test("CSV made from a table in a quote or a list item stays in it", () => {
  expect(run(toCsv, "> | a | b |\n> | --- | --- |\n> | c§ | d |")).toEqual({ took: true, text: "> [a,b\n> c,d]" });
  expect(run(toCsv, "- | a | b |\n  | --- | --- |\n  | c§ | d |")).toEqual({ took: true, text: "- [a,b\n  c,d]" });
});

test("outside a table, converting a table to CSV passes on and changes nothing", () => {
  expect(run(toCsv, "plain§ words, here")).toEqual({ took: false, text: "plain§ words, here" });
  expect(notices).toEqual([]);
});

const folder = join(import.meta.dirname, "../tables/fixtures");
const fixture = (name: string): string => readFileSync(join(folder, name), "utf8").slice(0, -1);

test.each(["empty", "lines", "pipes", "plain", "quoted", "unicode"])("in the editor the CSV of %s becomes its table, the parser finds the cells the CSV had, and the table becomes the same CSV", (name) => {
  const [csv, table] = [fixture(`${name}.csv`), fixture(`${name}.md`)];
  const made = apply(toTable, EditorState.create({ doc: csv, extensions: [editorLanguage("all")] })).state;
  expect(made.doc.toString()).toBe(table);
  const cells = tableRowsAt(made, 0)?.rows.map((row) => row.cells.map((cell) => textOf(made.sliceDoc(cell.from, cell.to))));
  expect(cells).toEqual(rowsOfTable(table));
  expect(apply(toCsv, made).state.doc.toString()).toBe(csv);
});

test("300 random tables go through both commands, and the parser finds every field in the table between them", () => {
  const next = seeded(193);
  for (let run = 0; run < 300; run += 1) {
    const rows = randomRows(next);
    // A first line that starts with a quote mark or a list mark is in that block, which is not what this run is about.
    const [header = [], ...body] = rows;
    const [first = "", ...rest] = header;
    const table = [[`h${first}`, ...rest], ...body];
    const csv = printCsv(table);
    const made = apply(toTable, EditorState.create({ doc: csv, selection: EditorSelection.range(0, csv.length), extensions: [editorLanguage("all")] })).state;
    expect(made.doc.toString(), `run ${run}, CSV ${JSON.stringify(csv)}`).toBe(tableOf(table));
    const cells = tableRowsAt(made, 0)?.rows.map((row) => row.cells.map((cell) => textOf(made.sliceDoc(cell.from, cell.to))));
    expect(cells, `run ${run}, table ${JSON.stringify(made.doc.toString())}`).toEqual(table);
    expect(apply(toCsv, made).state.doc.toString(), `run ${run}`).toBe(csv);
  }
});
