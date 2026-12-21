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

const order = ["completion", "snippetField", "schemaAbbreviation", "emmetAbbreviation", "tableCell", "listItem", "selectedLines", "typeTab"];

test("Tab and Shift-Tab ask the same seven rows in one order", () => {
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

const sql = (inside: string): string => "```sql\n" + inside + "\n```";
const usersTable = sql("CREATE TABLE users (\n  id uuid,\n  CONSTRAINT pk_users PRIMARY KEY (id)\n);");

test("in a sql block an abbreviation takes Tab, ahead of the snippet whose trigger it ends in", () => {
  // The abbreviation ends in pk, which is the key snippet's trigger.
  const state = note(sql("table:users>id:uuid.pk§"), false, withBuiltins());
  expect(applying(tabRows, state)).toEqual(["schemaAbbreviation", "typeTab"]);
  const expanded = after(tab, state);
  expect([expanded.doc.toString(), selected(expanded)]).toEqual([usersTable, "users"]);
  // The names are a live snippet's fields now, so the snippet's row has Tab and Shift-Tab.
  expect(applying(tabRows, expanded)).toEqual(["snippetField", "typeTab"]);
  const column = after(tab, expanded);
  expect([column.doc.toString(), selected(column)]).toEqual([usersTable, "id"]);
  expect(selected(after(shiftTab, column))).toBe("users");
});

test("Shift-Tab expands no abbreviation", () => {
  const state = note(sql("table:users>id:uuid.pk§"), false, withBuiltins());
  expect(applying(shiftTabRows, state)).toEqual(["typeTab"]);
  expect(press(shiftTab, state)).toEqual({ took: true, text: sql("table:users>id:uuid.pk§") });
});

test("the caret anywhere in an abbreviation is on it, and a faulty one keeps the key and its text", () => {
  const middle = note(sql("table:users>id:§uuid.pk"), false, withBuiltins());
  expect(rowFor(tabRows, middle)?.name).toBe("schemaAbbreviation");
  expect(after(tab, middle).doc.toString()).toBe(usersTable);
  const start = note(sql("§table:users>id:uuid.pk"), false, withBuiltins());
  expect(after(tab, start).doc.toString()).toBe(usersTable);
  // No group is named id, so nothing expands, and the key's snippet does not expand in its place.
  const faulty = note(sql("table:users>id.pk§"), false, withBuiltins());
  expect(applying(tabRows, faulty)).toEqual(["schemaAbbreviation", "typeTab"]);
  expect(press(tab, faulty)).toEqual({ took: true, text: sql("table:users>id.pk§") });
});

test("an abbreviation is one only on a sql block's own lines, with a caret and not a selection", () => {
  const places = ["table:users>id:uuid§", "```js\ntable:users>id:uuid§\n```", "```\ntable:users>id:uuid§\n```", "```sql table:users>id:uuid§\n\n```", sql("id uuid§"), sql("table:users>id:uuid §")];
  for (const text of places) expect(applying(tabRows, note(text, false, withBuiltins())), text).toEqual(["typeTab"]);
  // In prose a list item still nests, whatever its text.
  expect(press(tab, note("- a\n- table:users>id:uuid§", false, withBuiltins()))).toEqual({ took: true, text: "- a\n  - table:users>id:uuid§" });
  const whole = note(sql("table:users>id:uuid§"), false, withBuiltins());
  const picked = whole.update({ selection: EditorSelection.range(whole.selection.main.head - 4, whole.selection.main.head) }).state;
  expect(applying(tabRows, picked)).toEqual(["typeTab"]);
  expect(rowFor(tabRows, note(sql("table:users>id:uuid§"), true, withBuiltins()))).toBeUndefined();
});

test("a snippet's trigger still takes Tab in a sql block when the caret is in no abbreviation", () => {
  const state = note(sql("table:users>id:uuid.pk\npk§"), false, withBuiltins());
  expect(applying(tabRows, state)).toEqual(["snippetField", "typeTab"]);
  expect(after(tab, state).doc.toString()).toBe(sql("table:users>id:uuid.pk\nCONSTRAINT pk_table PRIMARY KEY (id)"));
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

const html = (inside: string): string => "```html\n" + inside + "\n```";
const css = (inside: string): string => "```css\n" + inside + "\n```";

test("in an html block an Emmet abbreviation takes Tab, and Tab then steps its empty places", () => {
  const state = note(html("ul>li*3§"), false, withBuiltins());
  expect(applying(tabRows, state)).toEqual(["emmetAbbreviation", "typeTab"]);
  expect(press(tab, state)).toEqual({ took: true, text: html("<ul>\n  <li>§</li>\n  <li></li>\n  <li></li>\n</ul>") });
  const expanded = after(tab, state);
  expect(applying(tabRows, expanded)).toEqual(["snippetField", "typeTab"]);
  expect(press(tab, expanded).text).toBe(html("<ul>\n  <li></li>\n  <li>§</li>\n  <li></li>\n</ul>"));
  expect(press(tab, note(html('<p class="lead">div.card>h2+p§'), false, withBuiltins())).text).toBe(html('<p class="lead"><div class="card">\n  <h2>§</h2>\n  <p></p>\n</div>'));
});

test("in a css block Tab expands m10 and df, and an indented abbreviation keeps its line's indent", () => {
  expect(press(tab, note(css("a {\n  m10§\n}"), false, withBuiltins()))).toEqual({ took: true, text: css("a {\n  margin: 10px;§\n}") });
  expect(press(tab, note(css("  df§"), false, withBuiltins()))).toEqual({ took: true, text: css("  display: flex;§") });
  expect(press(tab, note(html("<div>\n  ul>li*2§\n</div>"), false, withBuiltins())).text).toBe(html("<div>\n  <ul>\n    <li>§</li>\n    <li></li>\n  </ul>\n</div>"));
});

test("Tab expands no Emmet in prose, front matter, inline code, a sql, calc or js block, or on a fence's own line", () => {
  const places = ["ul>li*3§", "---\ntitle: ul>li*3§\n---\n", "Some `ul>li*3§` code", "```sql\nul>li*3§\n```", "```calc\ndf§\n```", "```js\nul>li*3§\n```", "```html ul>li*3§\n\n```", "```\nul>li*3§\n```"];
  for (const text of places) expect(applying(tabRows, note(text, false, withBuiltins())), text).toEqual(["typeTab"]);
  expect(press(tab, note("```sql\nul>li*3§\n```", false, withBuiltins()))).toEqual({ took: true, text: "```sql\nul>li*3\t§\n```" });
  expect(press(tab, note("- a\n- ul>li*3§", false, withBuiltins()))).toEqual({ took: true, text: "- a\n  - ul>li*3§" });
});

test("in an html block Tab with no abbreviation before the caret types a tab, and Shift-Tab expands nothing", () => {
  for (const before of ["<div>§", "  §", "§", "</ul>§"]) expect(press(tab, note(html(before), false, withBuiltins())), before).toEqual({ took: true, text: html(before.replace("§", "\t§")) });
  const state = note(html("ul>li*3§"), false, withBuiltins());
  expect(applying(shiftTabRows, state)).toEqual(["typeTab"]);
  expect(press(shiftTab, state)).toEqual({ took: true, text: html("ul>li*3§") });
  const picked = state.update({ selection: EditorSelection.range(state.selection.main.head - 2, state.selection.main.head) }).state;
  expect(applying(tabRows, picked)).toEqual(["typeTab"]);
});
