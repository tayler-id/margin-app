// @vitest-environment happy-dom
import { history, undo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, expect, test } from "vitest";
import type { PluginAnswer } from "../plugins/host";
import { type HookCommand, HookRunner, hooksFrom, parseHooks } from "./hooks";

// M32.7: `.margin/hooks.json` names a command to run on save and one to run on open. A save hook
// runs on the text about to be saved, an open hook may run only a command that changes no text,
// and a hook that fails leaves the note as it was and says why once.

afterEach(() => {
  document.body.innerHTML = "";
});

function view(doc: string, anchor: number): EditorView {
  return new EditorView({ state: EditorState.create({ doc, selection: { anchor }, extensions: [history()] }), parent: document.body });
}

const insert = (text: string) => (target: EditorView) => (target.dispatch({ changes: { from: target.state.selection.main.head, insert: text }, selection: { anchor: target.state.selection.main.head + text.length } }), true);
const steps: Record<string, (target: EditorView) => boolean> = {
  "editor.a": insert("a"),
  "editor.b": insert("b"),
  "editor.end": (target) => (target.dispatch({ selection: { anchor: target.state.doc.length } }), true),
  "editor.nothing": () => false,
  "editor.boom": (target) => {
    insert("x")(target);
    throw new Error("boom");
  },
};
const titles: Record<string, string> = { "editor.a": "Add a", "editor.nothing": "Do nothing", "editor.boom": "Explode", "editor.end": "Go to end", "macro.run.Tidy": "Tidy", "plugin.tidy.fix": "Fix (tidy)" };
const named: Record<string, HookCommand> = {
  "editor.a": { steps: ["editor.a"] },
  "editor.nothing": { steps: ["editor.nothing"] },
  "editor.boom": { steps: ["editor.boom"] },
  "editor.end": { steps: ["editor.end"] },
  "macro.run.Tidy": { steps: ["editor.a", "editor.nothing", "editor.b"] },
  "plugin.tidy.fix": { plugin: { name: "tidy", id: "fix" } },
};

function runner(answer: (text: string) => Promise<PluginAnswer> = async (text) => ({ text: text.toUpperCase() })) {
  const said: string[] = [];
  const called: string[] = [];
  const hooks = new HookRunner({
    find: (id) => named[id] ?? { problem: `Margin has no command ${id}.` },
    step: (id, target) => steps[id]?.(target) ?? false,
    call: (name, id, text) => {
      called.push(`${name}.${id} ${text}`);
      return answer(text);
    },
    titleOf: (id) => titles[id] ?? id,
    say: (text) => said.push(text),
  });
  return { hooks, said, called };
}

test("a hooks file names a save hook and an open hook, and says what is wrong with one it cannot use", () => {
  expect(parseHooks('{"save": "editor.formatDocument", "open": "editor.unfoldAll"}')).toEqual({ save: "editor.formatDocument", open: "editor.unfoldAll" });
  expect(parseHooks("{}")).toEqual({});
  expect(parseHooks("{ save")).toEqual({ problem: ".margin/hooks.json is not JSON, so no hook runs." });
  expect(parseHooks('["editor.a"]')).toEqual({ problem: '.margin/hooks.json must be an object such as {"save": "editor.formatDocument"}, so no hook runs.' });
  expect(parseHooks('{"close": "editor.a"}')).toEqual({ problem: '.margin/hooks.json names "close", and Margin runs hooks only on "save" and "open", so no hook runs.' });
  expect(parseHooks('{"save": 3}')).toEqual({ problem: '.margin/hooks.json\'s "save" must name a command, so no hook runs.' });
  expect(parseHooks('{"save": ""}')).toEqual({ problem: '.margin/hooks.json\'s "save" must name a command, so no hook runs.' });
});

test("the hooks file as native sends it: none runs no hook, and one native could not read says why", () => {
  expect(hooksFrom({})).toEqual({});
  expect(hooksFrom({ text: '{"open": "editor.unfoldAll"}' })).toEqual({ open: "editor.unfoldAll" });
  expect(hooksFrom({ problem: "It is larger than 1 MB." })).toEqual({ problem: "Margin could not read .margin/hooks.json, so no hook runs. It is larger than 1 MB." });
});

test("a save hook's change goes into the note before it is saved, as an undo step of its own", () => {
  const { hooks, said } = runner();
  hooks.set({ save: "editor.a" });
  const editor = view("xy", 1);
  editor.dispatch({ changes: { from: 2, insert: "z" } });
  expect(hooks.beforeSave(editor, true)).toBeUndefined();
  expect(editor.state.doc.toString()).toBe("xayz");
  undo(editor);
  expect(editor.state.doc.toString()).toBe("xyz");
  expect(said).toEqual([]);
});

test("no hooks, or a hooks file that is wrong, run nothing, and the file's problem is said once each time it is read", () => {
  const { hooks, said } = runner();
  const editor = view("xy", 1);
  expect(hooks.beforeSave(editor, true)).toBeUndefined();
  hooks.set({ problem: ".margin/hooks.json is not JSON, so no hook runs." });
  hooks.set({ problem: ".margin/hooks.json is not JSON, so no hook runs." });
  hooks.beforeSave(editor, true);
  expect(hooks.afterOpen(editor)).toBe(false);
  expect([editor.state.doc.toString(), said]).toEqual(["xy", [".margin/hooks.json is not JSON, so no hook runs.", ".margin/hooks.json is not JSON, so no hook runs."]]);
});

test("a save hook that fails leaves the note as it was and says why once, however many saves it fails", () => {
  const { hooks, said } = runner();
  const editor = view("xy", 1);
  for (const id of ["editor.nope", "editor.nothing", "macro.run.Tidy", "editor.boom"]) {
    hooks.set({ save: id });
    hooks.beforeSave(editor, true);
    hooks.beforeSave(editor, true);
    expect([id, editor.state.doc.toString(), editor.state.selection.main.head]).toEqual([id, "xy", 1]);
  }
  undo(editor);
  expect(editor.state.doc.toString()).toBe("xy");
  expect(said).toEqual([
    "The save hook left the note as it was. Margin has no command editor.nope.",
    "The save hook left the note as it was. Do nothing did nothing here.",
    "The save hook left the note as it was. Tidy stopped at Do nothing, which did nothing here.",
    "The save hook left the note as it was. Explode stopped on an error: boom",
  ]);
});

test("a plugin's save hook sends the whole note and its answer goes in before the save", async () => {
  const { hooks, called } = runner();
  hooks.set({ save: "plugin.tidy.fix" });
  const editor = view("ab\ncd", 1);
  editor.dispatch({ selection: { anchor: 0, head: 2 } });
  await hooks.beforeSave(editor, true);
  expect([editor.state.doc.toString(), called]).toEqual(["AB\nCD", ["tidy.fix ab\ncd"]]);
  editor.dispatch({ changes: { from: 5, insert: "!" }, userEvent: "input.type" });
  undo(editor);
  expect(editor.state.doc.toString()).toBe("AB\nCD");
  undo(editor);
  expect(editor.state.doc.toString()).toBe("ab\ncd");
});

test("a plugin's save hook is left out of a save that cannot wait, and of a note typed in while it worked", async () => {
  let answer: (reply: PluginAnswer) => void = () => undefined;
  const { hooks, called, said } = runner(() => new Promise((resolve) => (answer = resolve)));
  hooks.set({ save: "plugin.tidy.fix" });
  const editor = view("ab", 2);
  expect(hooks.beforeSave(editor, false)).toBeUndefined();
  expect(called).toEqual([]);
  const waiting = hooks.beforeSave(editor, true);
  expect(called).toEqual(["tidy.fix ab"]);
  editor.dispatch({ changes: { from: 2, insert: "c" } });
  answer({ text: "AB" });
  await waiting;
  expect([editor.state.doc.toString(), said]).toEqual(["abc", []]);
});

test("a plugin's save hook that fails leaves the note as it was and says why once", async () => {
  const { hooks, said } = runner(async () => ({ problem: "tidy did not answer in 2 seconds." }));
  hooks.set({ save: "plugin.tidy.fix" });
  const editor = view("ab", 2);
  await hooks.beforeSave(editor, true);
  await hooks.beforeSave(editor, true);
  expect([editor.state.doc.toString(), said]).toEqual(["ab", ["The save hook left the note as it was. tidy did not answer in 2 seconds."]]);
});

test("an open hook that changes no text runs on the note just opened", () => {
  const { hooks, said } = runner();
  hooks.set({ open: "editor.end" });
  const editor = view("xy", 0);
  expect(hooks.afterOpen(editor)).toBe(false);
  expect([editor.state.doc.toString(), editor.state.selection.main.head, said]).toEqual(["xy", 2, []]);
});

test("an open hook that would change the text is refused, and the note stays as it opened", () => {
  const { hooks, said, called } = runner();
  const editor = view("xy", 1);
  hooks.set({ open: "editor.a" });
  expect(hooks.afterOpen(editor)).toBe(true);
  expect(hooks.afterOpen(editor)).toBe(true);
  expect([editor.state.doc.toString(), editor.state.selection.main.head]).toEqual(["xy", 1]);
  undo(editor);
  expect(editor.state.doc.toString()).toBe("xy");
  hooks.set({ open: "plugin.tidy.fix" });
  expect(hooks.afterOpen(editor)).toBe(false);
  hooks.set({ open: "macro.run.Tidy" });
  expect(hooks.afterOpen(editor)).toBe(false);
  expect([editor.state.doc.toString(), called]).toEqual(["xy", []]);
  expect(said).toEqual([
    "The open hook left the note as it was. Add a changes the text, and opening a note never writes it.",
    "The open hook left the note as it was. Fix (tidy) is a plugin's command, which only changes text, and opening a note never writes it.",
    "The open hook left the note as it was. Tidy stopped at Do nothing, which did nothing here.",
  ]);
});

test("a save hook waits out a composition, so typing in an input method is never undone under the user", () => {
  const { hooks, said } = runner();
  hooks.set({ save: "editor.a" });
  const editor = view("xy", 1);
  editor.contentDOM.dispatchEvent(new CompositionEvent("compositionstart"));
  expect(editor.compositionStarted).toBe(true);
  expect(hooks.beforeSave(editor, true)).toBeUndefined();
  expect([editor.state.doc.toString(), said]).toEqual(["xy", []]);
  editor.contentDOM.dispatchEvent(new CompositionEvent("compositionend"));
  expect(editor.compositionStarted).toBe(false);
  hooks.beforeSave(editor, true);
  expect(editor.state.doc.toString()).toBe("xay");
});
