import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import { type Command, type EditorView, showTooltip } from "@codemirror/view";
import { afterEach, expect, test } from "vitest";
import { defaultSchemaConfig, setSchemaConfig } from "../schema/config";
import { parseSnippet } from "../snippets/parse";
import { abbreviationAt, abbreviations, connectAbbreviations, expandAbbreviation, expandAbbreviationOrSay } from "./abbrev";
import { insertSnippet, leaveSnippet, snippets } from "./snippets";
import { editorLanguage } from "./syntax";

const values = { TITLE: "", DATE: "", TIME: "", CLIPBOARD: "" };
const sql = (inside: string): string => "```sql\n" + inside + "\n```";

/** A note with the caret at `§` and the snippet engine on, as the page has it. */
function note(text: string): EditorState {
  const at = text.indexOf("§");
  if (at < 0) throw new Error(`no caret in ${JSON.stringify(text)}`);
  return EditorState.create({ doc: text.replace("§", ""), selection: EditorSelection.cursor(at), extensions: [editorLanguage("all"), snippets({ list: () => [], values: () => values }), abbreviations] });
}

/** Where each preview on screen stands, in note offsets. */
const previews = (state: EditorState): number[] => state.facet(showTooltip).flatMap((tooltip) => (tooltip ? [tooltip.pos] : []));

/** The state after `command`. */
function after(command: Command, state: EditorState): EditorState {
  let next = state;
  command({ state, dispatch: (tr: Transaction) => (next = tr.state) } as unknown as EditorView);
  return next;
}

/** Runs `command` and gives whether it took the key, the note after, and what it said. */
function run(command: Command, state: EditorState): { took: boolean; text: string; said: string[] } {
  const said: string[] = [];
  connectAbbreviations({ notice: (text) => said.push(text) });
  let next = state;
  const took = command({ state, dispatch: (tr: Transaction) => (next = tr.state) } as unknown as EditorView);
  return { took, text: next.doc.toString(), said };
}

afterEach(() => setSchemaConfig(defaultSchemaConfig));

test("the abbreviation at the caret is given with its place in the note", () => {
  expect(abbreviationAt(note(sql("-- soon\n  table:users>id:uuid§ -- next")))).toEqual({ from: 17, to: 36, text: "table:users>id:uuid" });
  expect(abbreviationAt(note(sql("table:users>id:uuid §")))).toBeNull();
  expect(abbreviationAt(note("table:users>id:uuid§"))).toBeNull();
  // In a quoted block the quote's mark is not part of it.
  expect(abbreviationAt(note("> ```sql\n> table:t>a:int§\n> ```"))).toEqual({ from: 11, to: 24, text: "table:t>a:int" });
});

test("Tab's command expands by the settings, and passes the key on where there is no abbreviation", () => {
  setSchemaConfig({ naming: { ...defaultSchemaConfig.naming, pk: "{table}_pkey" }, groups: { stamps: ["made_at timestamptz"] } });
  expect(run(expandAbbreviation, note(sql("table:users>id:uuid.pk+stamps§")))).toEqual({
    took: true,
    text: sql("CREATE TABLE users (\n  id uuid,\n  made_at timestamptz,\n  CONSTRAINT users_pkey PRIMARY KEY (id)\n);"),
    said: [],
  });
  expect(run(expandAbbreviation, note(sql("select 1§")))).toEqual({ took: false, text: sql("select 1"), said: [] });
});

test("an expansion in an indented or quoted block keeps each line under the first", () => {
  expect(run(expandAbbreviation, note("> ```sql\n> table:t>a:int§\n> ```")).text).toBe("> ```sql\n> CREATE TABLE t (\n>   a int\n> );\n> ```");
});

test("Expand Abbreviation says why it did nothing, in the fault's own sentence", () => {
  expect(run(expandAbbreviationOrSay, note(sql("table:users>id:uuid.pk§")))).toEqual({ took: true, text: sql("CREATE TABLE users (\n  id uuid,\n  CONSTRAINT pk_users PRIMARY KEY (id)\n);"), said: [] });
  expect(run(expandAbbreviationOrSay, note(sql("table:users>id:§")))).toEqual({ took: true, text: sql("table:users>id:"), said: ["A type goes here."] });
  expect(run(expandAbbreviationOrSay, note("some prose§"))).toEqual({ took: true, text: "some prose", said: ["Put the caret on an abbreviation in a sql block, such as table:users>id:uuid.pk."] });
});

test("the preview stands at the abbreviation's start, and follows an edit made elsewhere in the note", () => {
  const state = note(sql("table:t>a:int§"));
  expect(previews(state)).toEqual([7]);
  // An edit that sets no selection, as one from outside the editor does.
  expect(previews(state.update({ changes: { from: 0, insert: "Intro\n\n" } }).state)).toEqual([14]);
  // One that takes the abbreviation's start away takes the preview with it.
  expect(previews(state.update({ changes: { from: 7, to: 13 } }).state)).toEqual([]);
  expect(previews(note(sql("select 1§")))).toEqual([]);
});

test("a live snippet's field shows no preview, since Tab steps the fields there, and Esc brings it back", () => {
  const start = note(sql("§"));
  const at = start.selection.main.head;
  const live = after((view) => (insertSnippet(view, parseSnippet("${1:table:t>a:int} ${2:two}"), at, at, values), true), start);
  expect(live.doc.toString()).toBe(sql("table:t>a:int two"));
  // The caret inside the first field, which is still the snippet's.
  const inside = live.update({ selection: EditorSelection.cursor(at + 5) }).state;
  expect(abbreviationAt(inside)).toEqual({ from: 7, to: 20, text: "table:t>a:int" });
  expect(previews(inside)).toEqual([]);
  expect(previews(after(leaveSnippet, inside))).toEqual([7]);
});

test("a table: in a line comment is words, not an abbreviation", () => {
  // The critic's M21-P3-1: Tab after "-- see table:users" did nothing.
  expect(abbreviationAt(note(sql("-- see table:users§")))).toBeNull();
  expect(abbreviationAt(note(sql("id uuid, -- then table:users>id:uuid§")))).toBeNull();
  expect(run(expandAbbreviation, note(sql("-- see table:users§")))).toEqual({ took: false, text: sql("-- see table:users"), said: [] });
  expect(previews(note(sql("-- see table:users§")))).toEqual([]);
  // A hyphen or two in the abbreviation's own line elsewhere takes nothing from it.
  expect(abbreviationAt(note(sql("table:t>a:int§ -- later")))).toEqual({ from: 7, to: 20, text: "table:t>a:int" });
});
