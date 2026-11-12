import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { expect, test } from "vitest";
import { editorLanguage } from "./syntax";
import { rowFor, runRows, shiftTab, shiftTabRows, tab, tabRows, type TabRow } from "./tab";

/** A note with the caret at `§`, which leaves `|` free for a table's pipes. */
function note(before: string, readOnly = false): EditorState {
  const at = before.indexOf("§");
  if (at < 0) throw new Error(`no caret in ${JSON.stringify(before)}`);
  return EditorState.create({
    doc: before.replace("§", ""),
    selection: EditorSelection.cursor(at),
    extensions: [editorLanguage("all"), EditorState.readOnly.of(readOnly)],
  });
}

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

test("the snippet, abbreviation and table rows apply nowhere until their boxes fill them", () => {
  const table = note("| a | b |\n| --- | --- |\n| c§ | d |");
  const fence = note("```sql\nsel§\n```");
  for (const rows of [tabRows, shiftTabRows]) {
    expect(applying(rows, table)).toEqual(["typeTab"]);
    expect(applying(rows, fence)).toEqual(["typeTab"]);
  }
  expect(press(tab, table)).toEqual({ took: true, text: "| a | b |\n| --- | --- |\n| c\t§ | d |" });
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
