import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { expect, test } from "vitest";
import { editorLanguage } from "./syntax";
import { tableCommands } from "./table-commands";

/** Runs the command named `name` on a note with the caret at `§`, and gives the note with `[` `]` around the selection or `§` at a caret. */
function run(name: string, before: string): { took: boolean; text: string } {
  const at = before.indexOf("§");
  if (at < 0) throw new Error(`no caret in ${JSON.stringify(before)}`);
  const command: Command | undefined = tableCommands[name];
  if (!command) throw new Error(`no command ${name}`);
  let state = EditorState.create({ doc: before.replace("§", ""), selection: EditorSelection.cursor(at), extensions: [editorLanguage("all")] });
  const took = command({ state, dispatch: (tr: Transaction) => (state = tr.state) } as unknown as EditorView);
  const { from, to } = state.selection.main;
  const text = state.doc.toString();
  return { took, text: from === to ? `${text.slice(0, from)}§${text.slice(from)}` : `${text.slice(0, from)}[${text.slice(from, to)}]${text.slice(to)}` };
}

const top = "|Name|  Qty  |\n|:--|--:|\n";
const apples = "|  apples|3 |";
const pears = "| pears | 5 |";
/** The table with the caret in apples, then in 3, then in pears' 5. Its rows are spaced unevenly on purpose. */
const inApples = `${top}|  app§les|3 |\n${pears}`;
const inThree = `${top}|  apples|3§ |\n${pears}`;
const inFive = `${top}${apples}\n| pears | 5§ |`;
const inName = `|Na§me|  Qty  |\n|:--|--:|\n${apples}\n${pears}`;

test("the table's commands are these twenty", () => {
  expect(Object.keys(tableCommands)).toEqual([
    "table.insertRowAbove",
    "table.insertRowBelow",
    "table.deleteRow",
    "table.duplicateRow",
    "table.moveRowUp",
    "table.moveRowDown",
    "table.insertColumnLeft",
    "table.insertColumnRight",
    "table.deleteColumn",
    "table.duplicateColumn",
    "table.moveColumnLeft",
    "table.moveColumnRight",
    "table.alignLeft",
    "table.alignCenter",
    "table.alignRight",
    "table.alignNone",
    "table.sortAscending",
    "table.sortDescending",
    "table.toCsv",
    "table.fromDelimited",
  ]);
});

test("a row goes in above or below the caret's row, and every other line keeps its bytes", () => {
  expect(run("table.insertRowBelow", inApples)).toEqual({ took: true, text: `${top}${apples}\n| § |  |\n${pears}` });
  expect(run("table.insertRowAbove", inApples)).toEqual({ took: true, text: `${top}| § |  |\n${apples}\n${pears}` });
  expect(run("table.insertRowBelow", inFive)).toEqual({ took: true, text: `${top}${apples}\n${pears}\n|  | § |` });
});

test("under the header a new row is the first body row, and nothing goes above the header", () => {
  expect(run("table.insertRowBelow", inName)).toEqual({ took: true, text: `${top}| § |  |\n${apples}\n${pears}` });
  expect(run("table.insertRowAbove", inName)).toEqual({ took: true, text: inName });
});

test("deleting a row takes its whole line, and the caret goes to the row that takes its place", () => {
  expect(run("table.deleteRow", inApples)).toEqual({ took: true, text: `${top}| [pears] | 5 |` });
  expect(run("table.deleteRow", inFive)).toEqual({ took: true, text: `${top}|  apples|[3] |` });
  expect(run("table.deleteRow", `${top}|  app§les|3 |`)).toEqual({ took: true, text: "|[Name]|  Qty  |\n|:--|--:|" });
  expect(run("table.deleteRow", `${top}|  app§les|3 |\n\nafter`)).toEqual({ took: true, text: "|[Name]|  Qty  |\n|:--|--:|\n\nafter" });
  expect(run("table.deleteRow", inName)).toEqual({ took: true, text: inName });
});

test("the header is never deleted, wherever in the note its table starts", () => {
  const under = `Intro.\n\n|Na§me|  Qty  |\n|:--|--:|\n${apples}`;
  expect(run("table.deleteRow", under)).toEqual({ took: true, text: under });
});

test("a copy of a row goes under it with the same bytes, and a copy of the header is the first body row", () => {
  expect(run("table.duplicateRow", inApples)).toEqual({ took: true, text: `${top}${apples}\n|  [apples]|3 |\n${pears}` });
  expect(run("table.duplicateRow", inName)).toEqual({ took: true, text: `${top}|[Name]|  Qty  |\n${apples}\n${pears}` });
});

test("a copy of a row in a quote starts with the quote's mark", () => {
  expect(run("table.duplicateRow", "> | a | b |\n> | - | - |\n> | c§ | d |")).toEqual({ took: true, text: "> | a | b |\n> | - | - |\n> | c | d |\n> | [c] | d |" });
});

test("a row moves up or down past its neighbour with its bytes, and stops at the header and the end", () => {
  expect(run("table.moveRowDown", inApples)).toEqual({ took: true, text: `${top}${pears}\n|  [apples]|3 |` });
  expect(run("table.moveRowUp", inFive)).toEqual({ took: true, text: `${top}| pears | [5] |\n${apples}` });
  expect(run("table.moveRowUp", inApples)).toEqual({ took: true, text: inApples });
  expect(run("table.moveRowDown", inFive)).toEqual({ took: true, text: inFive });
  expect(run("table.moveRowDown", inName)).toEqual({ took: true, text: inName });
  expect(run("table.moveRowUp", inName)).toEqual({ took: true, text: inName });
});

test("a column goes in left or right of the caret's, in every row and in the line of dashes", () => {
  expect(run("table.insertColumnRight", inApples)).toEqual({ took: true, text: "| Name |  | Qty |\n| :--- | --- | ---: |\n| apples | § | 3 |\n| pears |  | 5 |" });
  expect(run("table.insertColumnLeft", inApples)).toEqual({ took: true, text: "|  | Name | Qty |\n| --- | :--- | ---: |\n| § | apples | 3 |\n|  | pears | 5 |" });
  expect(run("table.insertColumnRight", inThree)).toEqual({ took: true, text: "| Name | Qty |  |\n| :--- | ---: | --- |\n| apples | 3 | § |\n| pears | 5 |  |" });
});

test("deleting a column takes it from every row, and a table's only column stays", () => {
  expect(run("table.deleteColumn", inApples)).toEqual({ took: true, text: "| Qty |\n| ---: |\n| [3] |\n| 5 |" });
  expect(run("table.deleteColumn", inThree)).toEqual({ took: true, text: "| Name |\n| :--- |\n| [apples] |\n| pears |" });
  expect(run("table.deleteColumn", "| a |\n| - |\n| b§ |")).toEqual({ took: true, text: "| a |\n| - |\n| b§ |" });
});

test("a copy of a column goes to its right with its alignment", () => {
  expect(run("table.duplicateColumn", inThree)).toEqual({ took: true, text: "| Name | Qty | Qty |\n| :--- | ---: | ---: |\n| apples | 3 | [3] |\n| pears | 5 | 5 |" });
});

test("a column moves left or right with its alignment, and stops at the table's edges", () => {
  expect(run("table.moveColumnRight", inApples)).toEqual({ took: true, text: "| Qty | Name |\n| ---: | :--- |\n| 3 | [apples] |\n| 5 | pears |" });
  expect(run("table.moveColumnLeft", inThree)).toEqual({ took: true, text: "| Qty | Name |\n| ---: | :--- |\n| [3] | apples |\n| 5 | pears |" });
  expect(run("table.moveColumnLeft", inApples)).toEqual({ took: true, text: inApples });
  expect(run("table.moveColumnRight", inThree)).toEqual({ took: true, text: inThree });
});

test("a row with fewer cells than the header is filled out when its columns change", () => {
  expect(run("table.insertColumnRight", "| a | b | c |\n| - | - | - |\n| d§ |")).toEqual({ took: true, text: "| a |  | b | c |\n| --- | --- | --- | --- |\n| d | § |  |  |" });
});

test("a row longer than the header sets the table's width, for its cells and for the line of dashes", () => {
  expect(run("table.moveColumnRight", "| a | b |\n| - | - |\n| c | d§ | e |")).toEqual({ took: true, text: "| a |  | b |\n| --- | --- | --- |\n| c | e | [d] |" });
});

test("aligning a column rewrites only the line of dashes", () => {
  expect(run("table.alignCenter", inThree)).toEqual({ took: true, text: `|Name|  Qty  |\n| :--- | :---: |\n|  apples|[3] |\n${pears}` });
  expect(run("table.alignLeft", inThree)).toEqual({ took: true, text: `|Name|  Qty  |\n| :--- | :--- |\n|  apples|[3] |\n${pears}` });
  expect(run("table.alignRight", inApples)).toEqual({ took: true, text: `|Name|  Qty  |\n| ---: | ---: |\n|  [apples]|3 |\n${pears}` });
  expect(run("table.alignNone", inApples)).toEqual({ took: true, text: `|Name|  Qty  |\n| --- | ---: |\n|  [apples]|3 |\n${pears}` });
});

const unsorted = "| Item | Cost |\n| --- | --- |\n|b|  2 |\n| a | 10§ |\n|  c  |9|";

test("sorting orders the body rows by the caret's column, each row keeping its bytes, and the caret stays with its row", () => {
  expect(run("table.sortAscending", unsorted)).toEqual({ took: true, text: "| Item | Cost |\n| --- | --- |\n|b|  2 |\n|  c  |9|\n| a | [10] |" });
  expect(run("table.sortDescending", unsorted)).toEqual({ took: true, text: "| Item | Cost |\n| --- | --- |\n| a | [10] |\n|  c  |9|\n|b|  2 |" });
  expect(run("table.sortAscending", "| Item | Cost |\n| --- | --- |\n|b|  2 |\n| a§ | 10 |\n|  c  |9|")).toEqual({ took: true, text: "| Item | Cost |\n| --- | --- |\n| [a] | 10 |\n|b|  2 |\n|  c  |9|" });
});

test("sorting from the header sorts by that column, and a table already in order is left alone", () => {
  expect(run("table.sortAscending", "| Item | Co§st |\n| --- | --- |\n|b|  2 |\n| a | 10 |\n|  c  |9|")).toEqual({ took: true, text: "| Item | [Cost] |\n| --- | --- |\n|b|  2 |\n|  c  |9|\n| a | 10 |" });
  expect(run("table.sortAscending", "| Item | Cost |\n| --- | --- |\n|b|  2§ |\n|  c  |9|")).toEqual({ took: true, text: "| Item | Cost |\n| --- | --- |\n|b|  2§ |\n|  c  |9|" });
});

test("a table in a quote keeps its marks through a new row and a changed column", () => {
  expect(run("table.insertRowBelow", "> | a | b |\n> | - | - |\n> | c§ | d |")).toEqual({ took: true, text: "> | a | b |\n> | - | - |\n> | c | d |\n> | § |  |" });
  expect(run("table.deleteColumn", "> | a | b |\n> | - | - |\n> | c§ | d |")).toEqual({ took: true, text: "> | b |\n> | --- |\n> | [d] |" });
});

test("outside a table, and on its line of dashes, each of the eighteen that act on the caret's cell passes on and changes nothing", () => {
  // The two that convert read whole lines, not a cell. table-convert.test.ts says what they do in both places.
  const onACell = Object.keys(tableCommands).filter((name) => name !== "table.fromDelimited" && name !== "table.toCsv");
  expect(onACell.length).toBe(18);
  for (const name of onACell) {
    expect(run(name, "plain§ words"), name).toEqual({ took: false, text: "plain§ words" });
    expect(run(name, "| a | b |\n| --§- | --- |\n| c | d |"), name).toEqual({ took: false, text: "| a | b |\n| --§- | --- |\n| c | d |" });
  }
});

const prose = "Some prose right under the table.";

test("prose right under a table is not a row, and no command changes its bytes or moves it", () => {
  const under = (table: string): string => `${table}\n${prose}`;
  expect(run("table.deleteColumn", under(inApples))).toEqual({ took: true, text: under("| Qty |\n| ---: |\n| [3] |\n| 5 |") });
  expect(run("table.insertColumnRight", under(inApples))).toEqual({ took: true, text: under("| Name |  | Qty |\n| :--- | --- | ---: |\n| apples | § | 3 |\n| pears |  | 5 |") });
  expect(run("table.duplicateColumn", under(inApples))).toEqual({ took: true, text: under("| Name | Name | Qty |\n| :--- | :--- | ---: |\n| apples | [apples] | 3 |\n| pears | pears | 5 |") });
  expect(run("table.sortDescending", under(inApples))).toEqual({ took: true, text: under(`${top}${pears}\n|  [apples]|3 |`) });
  expect(run("table.moveRowDown", under(inFive))).toEqual({ took: true, text: under(inFive) });
  expect(run("table.duplicateRow", under(inFive))).toEqual({ took: true, text: under(`${top}${apples}\n${pears}\n| pears | [5] |`) });
  expect(run("table.insertRowBelow", under(inFive))).toEqual({ took: true, text: under(`${top}${apples}\n${pears}\n|  | § |`) });
  expect(run("table.deleteRow", under(inFive))).toEqual({ took: true, text: under(`${top}|  apples|[3] |`) });
  expect(run("table.alignCenter", under(inApples))).toEqual({ took: true, text: under(`|Name|  Qty  |\n| :---: | ---: |\n|  [apples]|3 |\n${pears}`) });
});

test("with the caret in prose right under a table, every command passes on", () => {
  const inProse = `${top}${apples}\n${pears}\nSome pro§se right under the table.`;
  for (const name of Object.keys(tableCommands).filter((each) => each !== "table.fromDelimited")) expect(run(name, inProse), name).toEqual({ took: false, text: inProse });
});
