import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { expect, test } from "vitest";
import { createMarkdown } from "../flavors/profiles";
import { editorLanguage } from "./syntax";
import { enterInTable, inTableRow, nextCell, prevCell } from "./tables";

/** A note with the caret at `§`, which leaves `|` free for a table's pipes. */
function note(before: string, profile: Parameters<typeof editorLanguage>[0] = "all"): EditorState {
  const at = before.indexOf("§");
  if (at < 0) throw new Error(`no caret in ${JSON.stringify(before)}`);
  return EditorState.create({ doc: before.replace("§", ""), selection: EditorSelection.cursor(at), extensions: [editorLanguage(profile)] });
}

/** The note after `commands` in turn, with `[` and `]` around the selection or `§` at a caret, and whether the last one took the key. */
function press(before: string, ...commands: Command[]): { took: boolean; text: string } {
  let state = note(before);
  let took = false;
  for (const command of commands) took = command({ state, dispatch: (tr: Transaction) => (state = tr.state) } as unknown as EditorView);
  const { from, to } = state.selection.main;
  const text = state.doc.toString();
  return { took, text: from === to ? `${text.slice(0, from)}§${text.slice(from)}` : `${text.slice(0, from)}[${text.slice(from, to)}]${text.slice(to)}` };
}

const head = "| a | b |\n| --- | --- |\n";

test("Tab goes to the next cell and selects what it holds", () => {
  expect(press(`${head}| c§ | dd |`, nextCell)).toEqual({ took: true, text: `${head}| c | [dd] |` });
  expect(press(`${head}| §c | dd |`, nextCell)).toEqual({ took: true, text: `${head}| c | [dd] |` });
});

test("Tab from a row's last cell goes to the next row's first, past the line of dashes", () => {
  expect(press("| a | b§ |\n| --- | --- |\n| c | d |", nextCell)).toEqual({ took: true, text: `${head}| [c] | d |` });
  expect(press(`${head}| c | d§ |\n| e | f |`, nextCell)).toEqual({ took: true, text: `${head}| c | d |\n| [e] | f |` });
});

test("an empty cell takes the caret between its spaces", () => {
  expect(press(`${head}| c§ |  |`, nextCell)).toEqual({ took: true, text: `${head}| c | § |` });
  expect(press(`${head}| c§ || e |`, nextCell)).toEqual({ took: true, text: `${head}| c |§| e |` });
  expect(press(`${head}| c§ | |`, nextCell)).toEqual({ took: true, text: `${head}| c | §|` });
});

test("Shift-Tab goes back a cell, up a row from a first cell, and stays on the table's first cell", () => {
  expect(press(`${head}| c | d§ |`, prevCell)).toEqual({ took: true, text: `${head}| [c] | d |` });
  expect(press(`${head}| c§ | d |`, prevCell)).toEqual({ took: true, text: "| a | [b] |\n| --- | --- |\n| c | d |" });
  expect(press(`| a§ | b |\n| --- | --- |\n| c | d |`, prevCell)).toEqual({ took: true, text: `| a§ | b |\n| --- | --- |\n| c | d |` });
});

test("Tab in the table's last cell adds a row with the header's number of cells and goes to its first", () => {
  expect(press(`${head}| c | d§ |`, nextCell)).toEqual({ took: true, text: `${head}| c | d |\n| § |  |` });
  expect(press("| a | b | c |\n| - | - | - |\n| d§ |", nextCell)).toEqual({ took: true, text: "| a | b | c |\n| - | - | - |\n| d |\n| § |  |  |" });
  expect(press(`${head}| c | d§ |\n\nafter`, nextCell)).toEqual({ took: true, text: `${head}| c | d |\n| § |  |\n\nafter` });
});

test("Enter goes down a row in the same column, and from the header past the line of dashes", () => {
  expect(press(`${head}| c | d§ |\n| e | ff |`, enterInTable)).toEqual({ took: true, text: `${head}| c | d |\n| e | [ff] |` });
  expect(press("| a§ | b |\n| --- | --- |\n| c | d |", enterInTable)).toEqual({ took: true, text: `${head}| [c] | d |` });
});

test("Enter into a shorter row goes to that row's last cell", () => {
  expect(press("| a | b | c |\n| - | - | - |\n| d | e | f§ |\n| g | h |", enterInTable)).toEqual({ took: true, text: "| a | b | c |\n| - | - | - |\n| d | e | f |\n| g | [h] |" });
});

test("Enter from a cell past the header's last column adds a row and goes to its last cell", () => {
  expect(press(`${head}| c | d | e§ |\n\nafter the table`, enterInTable)).toEqual({ took: true, text: `${head}| c | d | e |\n|  | § |\n\nafter the table` });
  expect(press(`${head}| c | d | e§ |`, enterInTable)).toEqual({ took: true, text: `${head}| c | d | e |\n|  | § |` });
});

test("an empty header with no body row gets a row, and is not taken away", () => {
  expect(press("|  | § |\n| --- | --- |", enterInTable)).toEqual({ took: true, text: "|  |  |\n| --- | --- |\n|  | § |" });
});

test("the caret's cell is the one it touches, with no spaces to tell by, and the last one after the closing pipe", () => {
  expect(press("|a|b|\n|-|-|\n|c§|d|", nextCell)).toEqual({ took: true, text: "|a|b|\n|-|-|\n|c|[d]|" });
  expect(press(`${head}| c | d |§`, nextCell)).toEqual({ took: true, text: `${head}| c | d |\n| § |  |` });
});

test("Enter in the last row adds a row and keeps the column", () => {
  expect(press(`${head}| c | d§ |`, enterInTable)).toEqual({ took: true, text: `${head}| c | d |\n|  | § |` });
  expect(press(`${head}| c§ | d |`, enterInTable)).toEqual({ took: true, text: `${head}| c | d |\n| § |  |` });
  expect(press("| a | b§ |\n| --- | --- |", enterInTable)).toEqual({ took: true, text: "| a | b |\n| --- | --- |\n|  | § |" });
});

test("Enter on an empty last row takes the row away and leaves the caret on a blank line under the table", () => {
  expect(press(`${head}| c | d |\n|  | § |`, enterInTable)).toEqual({ took: true, text: `${head}| c | d |\n§` });
  expect(press(`${head}| c | d |\n| § |  |\n\nafter`, enterInTable)).toEqual({ took: true, text: `${head}| c | d |\n§\n\nafter` });
  expect(press(`${head}| c | d§ |`, enterInTable, enterInTable)).toEqual({ took: true, text: `${head}| c | d |\n§` });
});

test("a pipe after a backslash is part of its cell", () => {
  expect(press(`${head}| a\\|b§ | c |`, nextCell)).toEqual({ took: true, text: `${head}| a\\|b | [c] |` });
  expect(press(`${head}| x§ | a\\|b |`, nextCell)).toEqual({ took: true, text: `${head}| x | [a\\|b] |` });
});

test("a row added inside a quote or a list item starts as its other rows do", () => {
  expect(press("> | a | b |\n> | - | - |\n> | c | d§ |", nextCell)).toEqual({ took: true, text: "> | a | b |\n> | - | - |\n> | c | d |\n> | § |  |" });
  expect(press("- item\n\n  | a | b |\n  | - | - |\n  | c | d§ |", nextCell)).toEqual({ took: true, text: "- item\n\n  | a | b |\n  | - | - |\n  | c | d |\n  | § |  |" });
});

test("an empty last row in a quote leaves the quote's mark on the blank line", () => {
  expect(press("> | a | b |\n> | - | - |\n> | § |  |", enterInTable)).toEqual({ took: true, text: "> | a | b |\n> | - | - |\n>§" });
});

test("a table written with no pipes at its edges is stepped through the same way, and its new row has them", () => {
  expect(press("a§ | b\n--- | ---\nc | d", nextCell)).toEqual({ took: true, text: "a | [b]\n--- | ---\nc | d" });
  expect(press("§a | b\n--- | ---\nc | d", nextCell)).toEqual({ took: true, text: "a | [b]\n--- | ---\nc | d" });
  expect(press("a | b\n--- | ---\nc | d§", nextCell)).toEqual({ took: true, text: "a | b\n--- | ---\nc | d\n| § |  |" });
});

test("a line with no pipe ends the table for the keys, and a line that is only a pipe is passed over", () => {
  // M19.1 read the line c as a row of one cell. M19.F3 changed that: it is text under the table.
  expect(press("a§ | b\n--- | ---\nc\nd | e", enterInTable)).toEqual({ took: true, text: "a | b\n--- | ---\n| § |  |\nc\nd | e" });
  expect(press("a | b\n--- | ---\nc§\nd | e", nextCell)).toEqual({ took: false, text: "a | b\n--- | ---\nc§\nd | e" });
  expect(press("a | b\n--- | ---\nc\nd§ | e", nextCell)).toEqual({ took: false, text: "a | b\n--- | ---\nc\nd§ | e" });
  expect(press("| a | b§ |\n|---|---|\n|\n| c | d |", nextCell)).toEqual({ took: true, text: "| a | b |\n|---|---|\n|\n| [c] | d |" });
  expect(press("| a | b |\n|---|---|\n|\n| c§ | d |", prevCell)).toEqual({ took: true, text: "| a | [b] |\n|---|---|\n|\n| c | d |" });
  expect(press("| a | b |\n|---|---|\n|§\n| c | d |", nextCell).took).toBe(false);
});

test("spaces after a row's last pipe are not a cell", () => {
  expect(press(`${head}| c | d§ |   `, nextCell)).toEqual({ took: true, text: `${head}| c | d |   \n| § |  |` });
});

test("the caret is in a table's row on its header and body lines, and nowhere else", () => {
  const rows = (before: string, profile: Parameters<typeof editorLanguage>[0] = "all"): boolean => inTableRow(note(before, profile));
  expect(rows(`${head}| c§ | d |`)).toBe(true);
  expect(rows("| a§ | b |\n| --- | --- |")).toBe(true);
  expect(rows(`${head}| c | d |§`)).toBe(true);
  expect(rows("| a | b |\n| --§- | --- |\n| c | d |")).toBe(false);
  expect(rows("plain § words | here")).toBe(false);
  expect(rows("```\n| a§ | b |\n| --- | --- |\n```")).toBe(false);
  expect(rows(`${head}| c | d |\n\nafter§`)).toBe(false);
  expect(rows(`${head}| c§ | d |`, "commonmark")).toBe(false);
});

test("outside a table each key passes on", () => {
  for (const command of [nextCell, prevCell, enterInTable]) expect(press("plain§", command)).toEqual({ took: false, text: "plain§" });
  expect(press("| a | b |\n| --§- | --- |\n| c | d |", enterInTable).took).toBe(false);
});

test("a selection that reaches past the row is not a cell's", () => {
  const state = EditorState.create({ doc: `${head}| c | d |\n| e | f |`, selection: EditorSelection.range(26, 40), extensions: [editorLanguage("all")] });
  expect(inTableRow(state)).toBe(false);
});

const prose = "Some prose right under the table.";

test("prose right under a table is not a row: Tab and Enter add their row above it, and neither key is the table's on it", () => {
  expect(press(`${head}| c | d§ |\n${prose}`, nextCell)).toEqual({ took: true, text: `${head}| c | d |\n| § |  |\n${prose}` });
  expect(press(`${head}| c | d§ |\n${prose}`, enterInTable)).toEqual({ took: true, text: `${head}| c | d |\n|  | § |\n${prose}` });
  expect(press(`${head}| § |  |\n${prose}`, enterInTable)).toEqual({ took: true, text: `${head}§\n${prose}` });
  for (const key of [nextCell, prevCell, enterInTable]) expect(press(`${head}| c | d |\nSome pro§se right under the table.`, key)).toEqual({ took: false, text: `${head}| c | d |\nSome pro§se right under the table.` });
  expect(inTableRow(note(`${head}| c | d |\nSome pro§se right under the table.`))).toBe(false);
  // In a quote the new row goes above the quote's own line of prose, under the same mark.
  expect(press("> | a | b |\n> | - | - |\n> | c | d§ |\n> some prose", nextCell)).toEqual({ took: true, text: "> | a | b |\n> | - | - |\n> | c | d |\n> | § |  |\n> some prose" });
  // An escaped pipe is a character, so a line whose only pipe is escaped is text too.
  expect(inTableRow(note(`${head}| c | d |\nthis \\| th§at`))).toBe(false);
});

test("the preview draws that line as a paragraph in two profiles and as a row in three, and the keys leave it alone in all five", () => {
  const table = `${head}| c | d |\n${prose}`;
  const drawn = (profile: Parameters<typeof editorLanguage>[0]): string => createMarkdown(profile).render(table);
  expect((["all", "multimarkdown"] as const).map((profile) => drawn(profile).includes(`<p>${prose}</p>`))).toEqual([true, true]);
  expect((["github", "obsidian", "pandoc"] as const).map((profile) => drawn(profile).includes(`<td>${prose}</td>`))).toEqual([true, true, true]);
  const inRow = (profile: Parameters<typeof editorLanguage>[0]): boolean => inTableRow(note(`${head}| c | d |\nSome pro§se right under the table.`, profile));
  expect((["all", "multimarkdown", "github", "obsidian", "pandoc"] as const).map(inRow)).toEqual([false, false, false, false, false]);
  // The rows above it are still the table's in each.
  const above = (profile: Parameters<typeof editorLanguage>[0]): boolean => inTableRow(note(`${head}| c§ | d |\n${prose}`, profile));
  expect((["all", "multimarkdown", "github", "obsidian", "pandoc"] as const).map(above)).toEqual([true, true, true, true, true]);
});
