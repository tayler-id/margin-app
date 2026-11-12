import { EditorSelection, EditorState, type Extension, type Transaction } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { expect, test } from "vitest";
import { parseSnippet } from "../snippets/parse";
import { insertSnippet, snippets } from "./snippets";
import { editorLanguage } from "./syntax";
import { builtinSnippets } from "../snippets/builtin";
import { rowFor, runRows, shiftTab, shiftTabRows, tab, tabRows, type TabRow } from "./tab";

/** A note with the caret at `§`, which leaves `|` free for a table's pipes. */
function note(before: string, readOnly = false, more: Extension = []): EditorState {
  const at = before.indexOf("§");
  if (at < 0) throw new Error(`no caret in ${JSON.stringify(before)}`);
  return EditorState.create({
    doc: before.replace("§", ""),
    selection: EditorSelection.cursor(at),
    extensions: [editorLanguage("all"), EditorState.readOnly.of(readOnly), more],
  });
}

const values = { TITLE: "", DATE: "", TIME: "", CLIPBOARD: "" };
/** The built-in snippets, switched on as the page has them. */
const engine = (): Extension => snippets({ list: () => [], values: () => values });
const withBuiltins = (): Extension => snippets({ list: () => builtinSnippets, values: () => values });

/** The state after `command`, for a test that reads more than the caret. */
function after(command: Command, state: EditorState): EditorState {
  let next = state;
  command({ state, dispatch: (tr: Transaction) => (next = tr.state) } as unknown as EditorView);
  return next;
}

const selected = (state: EditorState): string => state.sliceDoc(state.selection.main.from, state.selection.main.to);

/** Runs `command` on `state` and gives whether it took the key and the text after, with `§` at the caret. */
function press(command: Command, state: EditorState): { took: boolean; text: string } {
  let after = state;
  const took = command({ state, dispatch: (tr: Transaction) => (after = tr.state) } as unknown as EditorView);
  const head = after.selection.main.head;
  return { took, text: after.doc.sliceString(0, head) + "§" + after.doc.sliceString(head) };
}

/** The rows that would take the key in this state if each were asked alone. */
const applying = (rows: readonly TabRow[], state: EditorState): string[] => rows.filter((row) => row.applies(state)).map((row) => row.name);

const order = ["snippetField", "schemaAbbreviation", "tableCell", "listItem", "typeTab"];

test("Tab and Shift-Tab ask the same five rows in one order", () => {
  expect(tabRows.map((row) => row.name)).toEqual(order);
  expect(shiftTabRows.map((row) => row.name)).toEqual(order);
});

test("the first row that applies takes the key, and no row after it runs", () => {
  const ran: string[] = [];
  const row = (name: TabRow["name"], applies: boolean, took: boolean): TabRow => ({
    name,
    applies: () => applies,
    run: () => {
      ran.push(name);
      return took;
    },
  });
  const state = note("word§");
  const rows = [row("snippetField", false, true), row("tableCell", true, false), row("listItem", true, true), row("typeTab", true, true)];
  expect(rowFor(rows, state)?.name).toBe("tableCell");
  expect(press(runRows(rows), state).took).toBe(false);
  expect(ran).toEqual(["tableCell"]);
});

test("with no row that applies the key passes on", () => {
  const none: TabRow[] = [{ name: "typeTab", applies: () => false, run: () => true }];
  expect(rowFor(none, note("word§"))).toBeUndefined();
  expect(press(runRows(none), note("word§")).took).toBe(false);
});

test("in a list the list row takes Tab ahead of the row that types a tab", () => {
  const state = note("- a\n- b§");
  expect(applying(tabRows, state)).toEqual(["listItem", "typeTab"]);
  expect(applying(shiftTabRows, state)).toEqual(["listItem", "typeTab"]);
  expect(rowFor(tabRows, state)?.name).toBe("listItem");
  expect(press(tab, state)).toEqual({ took: true, text: "- a\n  - b§" });
  expect(press(shiftTab, note("- a\n  - b§"))).toEqual({ took: true, text: "- a\n- b§" });
});

test("outside a list only the last row applies, so Tab types a tab and Shift-Tab holds the key", () => {
  const state = note("word§");
  expect(applying(tabRows, state)).toEqual(["typeTab"]);
  expect(press(tab, state)).toEqual({ took: true, text: "word\t§" });
  expect(applying(shiftTabRows, note("\tword§"))).toEqual(["typeTab"]);
  expect(press(shiftTab, note("\tword§"))).toEqual({ took: true, text: "\tword§" });
});

test("a fenced code block inside a list item is not the list row's", () => {
  const state = note("- a\n- b\n\n  ```\n  x§\n  ```");
  expect(applying(tabRows, state)).toEqual(["typeTab"]);
  expect(press(tab, state)).toEqual({ took: true, text: "- a\n- b\n\n  ```\n  x\t§\n  ```" });
});

test("a live snippet's field takes Tab and Shift-Tab ahead of the list row", () => {
  const start = note("- a\n- §", false, engine());
  const at = start.selection.main.head;
  const live = after((view) => (insertSnippet(view, parseSnippet("${1:one} ${2:two}"), at, at, values), true), start);
  expect(live.doc.toString()).toBe("- a\n- one two");
  expect(applying(tabRows, live)).toEqual(["snippetField", "listItem", "typeTab"]);
  expect(applying(shiftTabRows, live)).toEqual(["snippetField", "listItem", "typeTab"]);
  const second = after(tab, live);
  expect([second.doc.toString(), selected(second)]).toEqual(["- a\n- one two", "two"]);
  const first = after(shiftTab, second);
  expect([first.doc.toString(), selected(first)]).toEqual(["- a\n- one two", "one"]);
  expect(after(shiftTab, first).doc.toString()).toBe("- a\n- one two");
});

test("a snippet's trigger takes Tab ahead of typing a tab, and Shift-Tab does not expand one", () => {
  const state = note("```sql\nidx§\n```", false, withBuiltins());
  expect(applying(tabRows, state)).toEqual(["snippetField", "typeTab"]);
  expect(applying(shiftTabRows, state)).toEqual(["typeTab"]);
  expect(after(tab, state).doc.toString()).toBe("```sql\nCREATE INDEX idx_table_column ON table (column);\n```");
  expect(after(shiftTab, state).doc.toString()).toBe("```sql\nidx\n```");
});

test("the abbreviation row applies nowhere until its box fills it", () => {
  const fence = note("```sql\nsel§\n```");
  for (const rows of [tabRows, shiftTabRows]) expect(applying(rows, fence)).toEqual(["typeTab"]);
});

test("in a table the cell row takes Tab and Shift-Tab ahead of typing a tab", () => {
  const table = note("| a | b |\n| --- | --- |\n| c§ | d |");
  for (const rows of [tabRows, shiftTabRows]) expect(applying(rows, table)).toEqual(["tableCell", "typeTab"]);
  expect(press(tab, table)).toEqual({ took: true, text: "| a | b |\n| --- | --- |\n| c | d§ |" });
  expect(press(shiftTab, table)).toEqual({ took: true, text: "| a | b§ |\n| --- | --- |\n| c | d |" });
  const dashes = note("| a | b |\n| --§- | --- |\n| c | d |");
  expect(applying(tabRows, dashes)).toEqual(["typeTab"]);
});

test("a table's cell takes Tab ahead of the list item its table sits in", () => {
  const state = note("- item\n\n  | a | b |\n  | - | - |\n  | c§ | d |");
  expect(applying(tabRows, state)).toEqual(["tableCell", "listItem", "typeTab"]);
  expect(applying(shiftTabRows, state)).toEqual(["tableCell", "listItem", "typeTab"]);
  expect(press(tab, state)).toEqual({ took: true, text: "- item\n\n  | a | b |\n  | - | - |\n  | c | d§ |" });
});

test("a read-only note has no row for either key, and its text stays", () => {
  for (const before of ["word§", "- a\n  - b\n  - c§"]) {
    const state = note(before, true);
    expect(rowFor(tabRows, state)).toBeUndefined();
    expect(rowFor(shiftTabRows, state)).toBeUndefined();
    expect(press(tab, state)).toEqual({ took: false, text: before });
    expect(press(shiftTab, state)).toEqual({ took: false, text: before });
  }
});
