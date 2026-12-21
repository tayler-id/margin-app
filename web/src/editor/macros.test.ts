// @vitest-environment happy-dom
import { history, undo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, expect, test } from "vitest";
import { answersLater, isRecording, leftOutNote, leftOutOfRecording, macroCommandSpecs, macroOf, recordRun, runMacro, startRecording, stopRecording } from "./macros";

// M32.6: Record Macro keeps the commands run until Stop Recording, and a macro runs them again in
// order as one undo step, stopping at the first that does nothing.

afterEach(() => {
  stopRecording();
  document.body.innerHTML = "";
});

function view(doc: string, anchor: number): EditorView {
  return new EditorView({ state: EditorState.create({ doc, selection: { anchor }, extensions: [history()] }), parent: document.body });
}

test("the commands run while recording are kept in order, and the macro commands themselves are not", () => {
  expect(isRecording()).toBe(false);
  recordRun("editor.bold");
  startRecording();
  expect(isRecording()).toBe(true);
  for (const id of ["editor.taskItem", "macro.record", "editor.toggleCheckbox", "macro.run.Tidy", "editor.moveBlockDown"]) recordRun(id);
  expect(stopRecording()).toEqual(["editor.taskItem", "editor.toggleCheckbox", "editor.moveBlockDown"]);
  expect([isRecording(), stopRecording()]).toEqual([false, undefined]);
});

test("each macro is a palette row under Macros, and its id names it back", () => {
  const list = [{ name: "Tidy up", commands: ["editor.taskItem"] }];
  expect(macroCommandSpecs(list)).toEqual([{ id: "macro.run.Tidy up", title: "Tidy up", place: "editor", owner: "web", group: "Macros", defaultKeys: [] }]);
  expect(macroOf("macro.run.Tidy up", list)).toEqual({ name: "Tidy up", commands: ["editor.taskItem"] });
  expect([macroOf("macro.run.Other", list), macroOf("editor.bold", list)]).toEqual([undefined, undefined]);
});

// Stand-ins for the table's commands, each a change at the caret or one that does nothing.
const commands: Record<string, (target: EditorView) => boolean> = {
  "editor.a": (target) => (target.dispatch({ changes: { from: target.state.selection.main.head, insert: "a" }, selection: { anchor: target.state.selection.main.head + 1 } }), true),
  "editor.b": (target) => (target.dispatch({ changes: { from: target.state.selection.main.head, insert: "b" }, selection: { anchor: target.state.selection.main.head + 1 } }), true),
  "editor.nothing": () => false,
};
const run = (id: string, target: EditorView): boolean => commands[id]?.(target) ?? false;

test("a macro runs its commands in order, and one undo takes all of it back", () => {
  const editor = view("xy", 1);
  expect(runMacro(editor, ["editor.a", "editor.b", "editor.a"], run)).toBeUndefined();
  expect([editor.state.doc.toString(), editor.state.selection.main.head]).toEqual(["xabay", 4]);
  undo(editor);
  expect(editor.state.doc.toString()).toBe("xy");
});

test("a macro stops at the first command that does nothing, keeps what ran before it as one step, and names it", () => {
  const editor = view("xy", 1);
  expect(runMacro(editor, ["editor.a", "editor.nothing", "editor.b"], run)).toBe("editor.nothing");
  expect(editor.state.doc.toString()).toBe("xay");
  undo(editor);
  expect(editor.state.doc.toString()).toBe("xy");
});

test("a macro that changes nothing leaves no undo step", () => {
  const editor = view("xy", 1);
  editor.dispatch({ changes: { from: 0, insert: "0" } });
  expect(runMacro(editor, ["editor.nothing"], run)).toBe("editor.nothing");
  undo(editor);
  expect(editor.state.doc.toString()).toBe("xy");
});

test("a command that answers later is left out of a recording, each once, and the toast names them", () => {
  expect([answersLater("plugin.probe.shout"), answersLater("ai.summarize"), answersLater("editor.taskItem")]).toEqual([true, true, false]);
  startRecording();
  for (const id of ["editor.taskItem", "plugin.probe.shout", "ai.summarize", "plugin.probe.shout"]) recordRun(id);
  expect([stopRecording(), leftOutOfRecording()]).toEqual([["editor.taskItem"], ["plugin.probe.shout", "ai.summarize"]]);
  expect([leftOutNote([]), leftOutNote(["Shout (probe)"]), leftOutNote(["A", "B", "C"])]).toEqual(["", " It leaves out Shout (probe), which answers later.", " It leaves out A, B and C, which answer later."]);
  startRecording();
  expect(leftOutOfRecording()).toEqual([]);
});
