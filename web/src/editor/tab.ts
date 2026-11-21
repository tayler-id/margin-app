import type { EditorState } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import { abbreviationAt, expandAbbreviation } from "./abbrev";
import { acceptGhost, hasGhost } from "./complete";
import { emmetAt, expandEmmet } from "./emmet";
import { indentLines, outdentLines, spansLines } from "./indent-lines";
import { indentListItems, inListItem, outdentListItems } from "./lists";
import { expandTrigger, nextField, prevField, snippetActive, triggerAt } from "./snippets";
import { inTableRow, nextCell, prevCell } from "./tables";

export type TabRowName = "completion" | "snippetField" | "schemaAbbreviation" | "emmetAbbreviation" | "tableCell" | "listItem" | "selectedLines" | "typeTab";

/** One thing Tab or ⇧Tab can do, and where the caret must be for it. */
export interface TabRow {
  readonly name: TabRowName;
  readonly applies: (state: EditorState) => boolean;
  readonly run: Command;
}

const never = (): boolean => false;
const always = (): boolean => true;
const declines: Command = () => false;

const typeTab: Command = ({ state, dispatch }) => {
  dispatch(state.update(state.replaceSelection("\t"), { scrollIntoView: true, userEvent: "input" }));
  return true;
};

/** ⇧Tab at a caret outside a list changes nothing and keeps the key, as in a Mac text view. */
const hold: Command = () => true;

/**
 * Tab's rows (M18.1). The first that applies takes the key and no later row is asked, so a snippet's
 * field wins inside a table and a table's cell wins inside a list. The snippet row steps to the next
 * field of a live snippet, or expands the trigger before the caret (M18.2). The table row goes to
 * the next cell, and past the last one adds a row (M19.1). The abbreviation row expands the
 * abbreviation the caret is in (M21.6). One can end in a snippet's trigger, as
 * `table:users>id:uuid.pk` ends in `pk`, so a trigger inside an abbreviation is not the snippet row's.
 * The Emmet row expands the abbreviation before the caret in an html or css block (M39.7).
 * A selection that holds a line break has its lines indented (M24.7), so the last row types a tab
 * only at a caret or over a selection within one line. While Complete as I Type's grey text shows,
 * Tab takes it before anything else (M41.11).
 */
export const tabRows: readonly TabRow[] = [
  { name: "completion", applies: hasGhost, run: acceptGhost },
  { name: "snippetField", applies: (state) => snippetActive(state) || (abbreviationAt(state) === null && triggerAt(state) !== null), run: (view) => nextField(view) || expandTrigger(view) },
  { name: "schemaAbbreviation", applies: (state) => abbreviationAt(state) !== null, run: expandAbbreviation },
  { name: "emmetAbbreviation", applies: (state) => emmetAt(state) !== null, run: expandEmmet },
  { name: "tableCell", applies: inTableRow, run: nextCell },
  { name: "listItem", applies: inListItem, run: indentListItems },
  { name: "selectedLines", applies: spansLines, run: indentLines },
  { name: "typeTab", applies: always, run: typeTab },
];

/** ⇧Tab's rows, in Tab's order. An abbreviation only expands forward, so its rows here stay empty. */
export const shiftTabRows: readonly TabRow[] = [
  { name: "completion", applies: never, run: declines },
  { name: "snippetField", applies: snippetActive, run: prevField },
  { name: "schemaAbbreviation", applies: never, run: declines },
  { name: "emmetAbbreviation", applies: never, run: declines },
  { name: "tableCell", applies: inTableRow, run: prevCell },
  { name: "listItem", applies: inListItem, run: outdentListItems },
  { name: "selectedLines", applies: spansLines, run: outdentLines },
  { name: "typeTab", applies: always, run: hold },
];

/** The row that takes the key. A read-only note has none, so no row checks for one itself. */
export function rowFor(rows: readonly TabRow[], state: EditorState): TabRow | undefined {
  return state.readOnly ? undefined : rows.find((row) => row.applies(state));
}

/** A command that runs the first row that applies and gives its answer. With no such row the key passes on. */
export const runRows =
  (rows: readonly TabRow[]): Command =>
  (view) =>
    rowFor(rows, view.state)?.run(view) ?? false;

export const tab = runRows(tabRows);
export const shiftTab = runRows(shiftTabRows);
