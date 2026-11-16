// @vitest-environment happy-dom
import { history, undo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, expect, test } from "vitest";
import type { PluginSpec } from "../bridge/protocol";
import { allCommands, setPluginCommands } from "../commands/registry";
import { connectPluginRunner, pluginChange, pluginCommandOf, pluginCommandSpecs, pluginSlashRows, runPluginCommand, runPluginSlash } from "./commands";
import type { PluginAnswer } from "./host";

// M32.4: a plugin's commands in the palette and its slash rows in the slash menu, each run
// applying the plugin's answer as one undo step.

const wordcount: PluginSpec = { name: "wordcount", commands: [{ id: "count", title: "Count Words" }, { id: "upper", title: "Upper Case" }], slash: [{ id: "stamp", title: "Word Stamp" }], blocks: [] };
const quiet: PluginSpec = { name: "quiet", commands: [], slash: [{ id: "date", title: "Date" }], blocks: [] };

afterEach(() => {
  setPluginCommands([]);
  document.body.innerHTML = "";
});

function view(doc: string, anchor: number, head = anchor): EditorView {
  return new EditorView({ state: EditorState.create({ doc, selection: { anchor, head }, extensions: [history()] }), parent: document.body });
}

function runner(answer: (text: string) => PluginAnswer) {
  const asked: string[] = [];
  const toasts: string[] = [];
  connectPluginRunner({
    call: (name, kind, id, text) => {
      asked.push(`${name} ${kind} ${id} ${JSON.stringify(text)}`);
      return Promise.resolve(answer(text));
    },
    toast: (text) => toasts.push(text),
  });
  return { asked, toasts };
}

test("each plugin command is a palette row in Plugins, named with its plugin, and its id names it back", () => {
  expect(pluginCommandSpecs([wordcount, quiet])).toEqual([
    { id: "plugin.wordcount.count", title: "Count Words (wordcount)", place: "editor", owner: "web", group: "Plugins", defaultKeys: [] },
    { id: "plugin.wordcount.upper", title: "Upper Case (wordcount)", place: "editor", owner: "web", group: "Plugins", defaultKeys: [] },
  ]);
  setPluginCommands([wordcount]);
  expect(allCommands().filter(({ group }) => group === "Plugins").map(({ id }) => id)).toEqual(["plugin.wordcount.count", "plugin.wordcount.upper"]);
  expect(pluginCommandOf("plugin.wordcount.count")).toEqual({ name: "wordcount", id: "count" });
  expect([pluginCommandOf("plugin.wordcount"), pluginCommandOf("editor.bold"), pluginCommandOf("plugin.Word.count")]).toEqual([undefined, undefined, undefined]);
});

test("the slash menu's plugin rows filter by what is typed", () => {
  expect(pluginSlashRows("", [wordcount, quiet])).toEqual([
    { name: "wordcount", id: "stamp", title: "Word Stamp (wordcount)" },
    { name: "quiet", id: "date", title: "Date (quiet)" },
  ]);
  expect(pluginSlashRows("sta", [wordcount, quiet]).map(({ id }) => id)).toEqual(["stamp"]);
});

test("an answer takes the selection's place, or changes the whole note by its least change, or nothing when it is the same", () => {
  expect(pluginChange("one two three", 4, 7, "TWO")).toEqual({ from: 4, to: 7, insert: "TWO" });
  expect(pluginChange("one two three", 0, 0, "one 2 three")).toEqual({ from: 4, to: 7, insert: "2" });
  expect(pluginChange("one two three", 4, 7, "two")).toBeNull();
  expect(pluginChange("same", 2, 2, "same")).toBeNull();
});

test("a command gets the selection, or the whole note, and its answer is one undo step apart from typing on either side", async () => {
  const { asked } = runner((text) => ({ text: text.toUpperCase() }));
  const editor = view("quiet words here", 6, 11);
  await runPluginCommand(editor, "wordcount", "upper");
  expect(asked).toEqual(['wordcount command upper "words"']);
  expect(editor.state.doc.toString()).toBe("quiet WORDS here");
  editor.dispatch({ changes: { from: 16, insert: "!" }, userEvent: "input.type" });
  undo(editor);
  expect(editor.state.doc.toString()).toBe("quiet WORDS here");
  undo(editor);
  expect(editor.state.doc.toString()).toBe("quiet words here");

  const whole = view("all of it", 9);
  whole.dispatch({ changes: { from: 9, insert: "!" }, userEvent: "input.type" });
  await runPluginCommand(whole, "wordcount", "upper");
  expect(asked.at(-1)).toBe('wordcount command upper "all of it!"');
  expect(whole.state.doc.toString()).toBe("ALL OF IT!");
  undo(whole);
  expect(whole.state.doc.toString()).toBe("all of it!");
});

test("a problem, an answer after the note changed, and a read-only note each change nothing and say why", async () => {
  const problem = runner(() => ({ problem: "wordcount has not started yet." }));
  const editor = view("quiet words", 0);
  await runPluginCommand(editor, "wordcount", "upper");
  expect([editor.state.doc.toString(), problem.toasts]).toEqual(["quiet words", ["wordcount has not started yet."]]);

  let release: (answer: PluginAnswer) => void = () => {};
  const late: string[] = [];
  connectPluginRunner({ call: () => new Promise((resolve) => (release = resolve)), toast: (text) => late.push(text) });
  const running = runPluginCommand(editor, "wordcount", "upper");
  editor.dispatch({ changes: { from: 0, insert: "very " } });
  release({ text: "QUIET WORDS" });
  await running;
  expect([editor.state.doc.toString(), late]).toEqual(["very quiet words", ["wordcount answered after the note changed, so Margin left the note as it was."]]);

  const locked = runner(() => ({ text: "X" }));
  const readOnly = new EditorView({ state: EditorState.create({ doc: "kept", extensions: [EditorState.readOnly.of(true)] }), parent: document.body });
  await runPluginCommand(readOnly, "wordcount", "upper");
  expect([readOnly.state.doc.toString(), locked.asked, locked.toasts]).toEqual(["kept", [], ["This note is read-only, so no plugin can change it."]]);
});

test("a slash row gets the line before the slash and its answer takes the typed slash's place as one step", async () => {
  const { asked } = runner((line) => ({ text: `[${line.trim()}]` }));
  const editor = view("Done today /sta", 15);
  await runPluginSlash(editor, "wordcount", "stamp", 11, 15);
  expect(asked).toEqual(['wordcount slash stamp "Done today "']);
  expect([editor.state.doc.toString(), editor.state.selection.main.head]).toEqual(["Done today [Done today]", 23]);
  undo(editor);
  expect(editor.state.doc.toString()).toBe("Done today /sta");
});
