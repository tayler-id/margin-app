import { autocompletion, CompletionContext, completionStatus } from "@codemirror/autocomplete";
import { history, redo, undo } from "@codemirror/commands";
import { EditorSelection, EditorState, type Extension, Transaction, type TransactionSpec } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { expect, test } from "vitest";
import { builtinSnippets, type Snippet } from "../snippets/builtin";
import { parseSnippet } from "../snippets/parse";
import { choiceSource, expandTrigger, insertSnippet, leaveSnippet, nextField, prevField, putSnippet, snippetActive, snippets, triggerAt } from "./snippets";
import { editorLanguage } from "./syntax";

const values = { TITLE: "Plan", DATE: "2026-11-12", TIME: "09:30", CLIPBOARD: "copied" };
const prose = (name: string, trigger: string, body: string): Snippet => ({ name, trigger, parts: parseSnippet(body), scope: "prose" });
const list = [...builtinSnippets, prose("Pair", "pair", "${1:a} and ${2:b}"), prose("Heading", "head", "# $TITLE, $DATE")];

/** A stand-in for the view: a state that each dispatched transaction replaces. */
interface Editor {
  state: EditorState;
  readonly view: EditorView;
  /** The note with `[` and `]` around the selection, or `§` at a caret. */
  readonly shown: () => string;
  readonly run: (command: Command) => boolean;
  /** Types over the selection, as a key would. */
  readonly type: (text: string) => void;
}

/** A note with the caret at `§`. */
function editor(before: string, readOnly = false, more: Extension = []): Editor {
  const at = before.indexOf("§");
  if (at < 0) throw new Error(`no caret in ${JSON.stringify(before)}`);
  const made: Editor = {
    state: EditorState.create({
      doc: before.replace("§", ""),
      selection: EditorSelection.cursor(at),
      extensions: [editorLanguage("all"), history(), snippets({ list: () => list, values: () => values }), EditorState.readOnly.of(readOnly), more],
    }),
    view: {
      get state() {
        return made.state;
      },
      dispatch: (tr: Transaction | TransactionSpec) => {
        made.state = (tr instanceof Transaction ? tr : made.state.update(tr)).state;
      },
    } as unknown as EditorView,
    shown: () => {
      const { from, to } = made.state.selection.main;
      const text = made.state.doc.toString();
      return from === to ? `${text.slice(0, from)}§${text.slice(from)}` : `${text.slice(0, from)}[${text.slice(from, to)}]${text.slice(to)}`;
    },
    run: (command) => command(made.view),
    type: (text) => {
      made.state = made.state.update(made.state.replaceSelection(text), { userEvent: "input.type" }).state;
    },
  };
  return made;
}

const fence = (inside: string): string => `\`\`\`sql\n${inside}\n\`\`\``;

test("Tab after a trigger in its fence puts the snippet in and selects its first field", () => {
  const note = editor(fence("idx§"));
  expect(triggerAt(note.state)?.snippet.name).toBe("Index");
  expect(note.run(expandTrigger)).toBe(true);
  expect(note.shown()).toBe(fence("CREATE INDEX idx_[table]_column ON table (column);"));
  expect(snippetActive(note.state)).toBe(true);
});

test("typing in a field writes every place the field appears", () => {
  const note = editor(fence("idx§"));
  note.run(expandTrigger);
  note.type("users");
  expect(note.shown()).toBe(fence("CREATE INDEX idx_users§_column ON users (column);"));
  note.type("2");
  expect(note.shown()).toBe(fence("CREATE INDEX idx_users2§_column ON users2 (column);"));
  expect(snippetActive(note.state)).toBe(true);
});

test("typing in a later copy of a field writes the copies before it", () => {
  const note = editor(fence("idx§"));
  note.run(expandTrigger);
  const second = note.state.doc.toString().indexOf("ON table") + 3;
  note.state = note.state.update({ selection: EditorSelection.range(second, second + 5) }).state;
  expect(snippetActive(note.state)).toBe(true);
  note.type("t");
  expect(note.shown()).toBe(fence("CREATE INDEX idx_t_column ON t§ (column);"));
});

test("Tab and Shift-Tab step through the fields, and the last stop ends the snippet", () => {
  const note = editor(fence("idx§"));
  note.run(expandTrigger);
  expect(note.run(nextField)).toBe(true);
  expect(note.shown()).toBe(fence("CREATE INDEX idx_table_[column] ON table (column);"));
  expect(note.run(prevField)).toBe(true);
  expect(note.shown()).toBe(fence("CREATE INDEX idx_[table]_column ON table (column);"));
  expect(note.run(prevField)).toBe(true);
  expect(note.shown()).toBe(fence("CREATE INDEX idx_[table]_column ON table (column);"));
  note.run(nextField);
  expect(snippetActive(note.state)).toBe(true);
  expect(note.run(nextField)).toBe(true);
  expect(note.shown()).toBe(fence("CREATE INDEX idx_table_column ON table (column);§"));
  expect(snippetActive(note.state)).toBe(false);
  expect(note.run(nextField)).toBe(false);
  expect(note.run(prevField)).toBe(false);
});

test("a field that was typed in keeps its place when Tab comes back to it", () => {
  const note = editor(fence("idx§"));
  note.run(expandTrigger);
  note.type("orders");
  note.run(nextField);
  note.type("placed_at");
  expect(note.shown()).toBe(fence("CREATE INDEX idx_orders_placed_at§ ON orders (placed_at);"));
  note.run(prevField);
  expect(note.shown()).toBe(fence("CREATE INDEX idx_[orders]_placed_at ON orders (placed_at);"));
});

test("moving the caret out of the field ends the snippet", () => {
  const note = editor(fence("idx§"));
  note.run(expandTrigger);
  note.state = note.state.update({ selection: EditorSelection.cursor(0) }).state;
  expect(snippetActive(note.state)).toBe(false);
});

test("Esc ends the snippet and keeps the text, and with no snippet it passes the key on", () => {
  const note = editor(fence("idx§"));
  expect(note.run(leaveSnippet)).toBe(false);
  note.run(expandTrigger);
  expect(note.run(leaveSnippet)).toBe(true);
  expect(snippetActive(note.state)).toBe(false);
  expect(note.shown()).toBe(fence("CREATE INDEX idx_[table]_column ON table (column);"));
  note.type("x");
  expect(note.shown()).toBe(fence("CREATE INDEX idx_x§_column ON table (column);"));
});

test("one undo takes the snippet out and puts the trigger back", () => {
  const note = editor(fence("§"));
  note.type("idx");
  note.run(expandTrigger);
  expect(note.run(undo)).toBe(true);
  expect(note.state.doc.toString()).toBe(fence("idx"));
  expect(snippetActive(note.state)).toBe(false);
});

test("an undo of typing in a linked field takes back every copy, and writes nothing twice", () => {
  const note = editor(fence("§"));
  note.type("idx");
  note.run(expandTrigger);
  note.type("users");
  note.run(undo);
  expect(note.state.doc.toString()).toBe(fence("CREATE INDEX idx_table_column ON table (column);"));
  expect(snippetActive(note.state)).toBe(true);
  note.run(nextField);
  expect(note.shown()).toBe(fence("CREATE INDEX idx_table_[column] ON table (column);"));
});

test("a change that touches two copies of a field at once is left as it was made", () => {
  const note = editor(fence("idx§"));
  note.run(expandTrigger);
  const text = note.state.doc.toString();
  const first = text.indexOf("table");
  const second = text.indexOf("table", first + 1);
  note.state = note.state.update({
    changes: [
      { from: first, to: first + 5, insert: "a" },
      { from: second, to: second + 5, insert: "b" },
    ],
  }).state;
  expect(note.state.doc.toString()).toBe(fence("CREATE INDEX idx_a_column ON b (column);"));
});

test("a snippet with fields put into a linked field of a live one writes that place alone, and takes over", () => {
  const note = editor(fence("idx§"));
  note.run(expandTrigger);
  const { from, to } = note.state.selection.main;
  insertSnippet(note.view, parseSnippet("${1:a}_${2:b}"), from, to, values);
  expect(note.shown()).toBe(fence("CREATE INDEX idx_[a]_b_column ON table (column);"));
  note.type("x");
  expect(note.shown()).toBe(fence("CREATE INDEX idx_x§_b_column ON table (column);"));
  note.run(nextField);
  expect(note.shown()).toBe(fence("CREATE INDEX idx_x_[b]_column ON table (column);"));
});

test("a snippet with no field put into a linked field goes into each copy, and the live snippet stays live", () => {
  const note = editor(fence("idx§"));
  note.run(expandTrigger);
  const { from, to } = note.state.selection.main;
  insertSnippet(note.view, parseSnippet("users"), from, to, values);
  expect(note.shown()).toBe(fence("CREATE INDEX idx_users§_column ON users (column);"));
  expect(snippetActive(note.state)).toBe(true);
  note.run(nextField);
  expect(note.shown()).toBe(fence("CREATE INDEX idx_users_[column] ON users (column);"));
});

test("a redo after an undo of a snippet puts its text back and starts no live snippet", () => {
  const note = editor(fence("§"));
  note.type("idx");
  note.run(expandTrigger);
  note.run(undo);
  expect(note.run(redo)).toBe(true);
  expect(note.state.doc.toString()).toBe(fence("CREATE INDEX idx_table_column ON table (column);"));
  expect(snippetActive(note.state)).toBe(false);
  expect(note.run(nextField)).toBe(false);
});

test("a snippet with no field leaves the caret at its end and starts nothing", () => {
  const note = editor(fence("  audit§"));
  note.run(expandTrigger);
  expect(note.shown()).toBe(fence("  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP§"));
  expect(snippetActive(note.state)).toBe(false);
});

test("a trigger is text outside its scope, on a fence's own line, after a selection and in a read-only note", () => {
  expect(triggerAt(editor("idx§").state)).toBeNull();
  expect(triggerAt(editor("```js\nidx§\n```").state)).toBeNull();
  expect(triggerAt(editor("```sql idx§\n\n```").state)).toBeNull();
  expect(triggerAt(editor(fence("xidx§")).state)).toBeNull();
  expect(triggerAt(editor(fence("pair§")).state)).toBeNull();
  expect(triggerAt(editor("`pair§`").state)).toBeNull();
  expect(triggerAt(editor("a pair§").state)?.snippet.name).toBe("Pair");
  const selected = editor(fence("idx§"));
  selected.state = selected.state.update({ selection: EditorSelection.range(selected.state.selection.main.head - 3, selected.state.selection.main.head) }).state;
  expect(triggerAt(selected.state)).toBeNull();
  expect(editor("word§").run(expandTrigger)).toBe(false);
});

test("without the snippet extension no trigger matches", () => {
  const bare = EditorState.create({ doc: fence("idx"), selection: EditorSelection.cursor(10), extensions: [editorLanguage("all")] });
  expect(bare.sliceDoc(7, 10)).toBe("idx");
  expect(triggerAt(bare)).toBeNull();
  expect(snippetActive(bare)).toBe(false);
});

test("a field with no default takes what is typed, and Shift-Tab comes back to all of it", () => {
  const note = editor("§");
  insertSnippet(note.view, parseSnippet("${1} = ${2};"), 0, 0, values);
  expect(note.shown()).toBe("§ = ;");
  note.type("x");
  note.type("y");
  note.run(nextField);
  note.type("1");
  expect(note.shown()).toBe("xy = 1§;");
  note.run(prevField);
  expect(note.shown()).toBe("[xy] = 1;");
});

test("typing over a snippet's only field keeps the snippet live", () => {
  const note = editor("§");
  insertSnippet(note.view, parseSnippet("${1:name}"), 0, 0, values);
  expect(note.shown()).toBe("[name]");
  note.type("x");
  expect(snippetActive(note.state)).toBe(true);
  note.run(nextField);
  expect(note.shown()).toBe("x§");
  expect(snippetActive(note.state)).toBe(false);
});

test("two copies of a field with nothing between them are not linked", () => {
  const note = editor("§");
  insertSnippet(note.view, parseSnippet("${1}${1}!$0"), 0, 0, values);
  note.type("a");
  expect(note.shown()).toBe("a§!");
});

test("a snippet whose first field has choices asks for the list as it goes in", () => {
  const listed = (body: string): string | null => {
    const note = editor("§", false, autocompletion({ override: [choiceSource] }));
    insertSnippet(note.view, parseSnippet(body), 0, 0, values);
    return completionStatus(note.state);
  };
  expect(listed("${1|a,b|} $2")).toBe("pending");
  expect(listed("${1:a} $2")).toBeNull();
});

/** A note whose host answers a clipboard read with `answer`, or fails it. */
function withClipboard(before: string, answer: string | Error): Editor {
  const clipboard = (): Promise<string> => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer));
  const note = editor(before);
  note.state = EditorState.create({
    doc: note.state.doc,
    selection: note.state.selection,
    extensions: [editorLanguage("all"), history(), snippets({ list: () => list, values: () => values, clipboard })],
  });
  return note;
}

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

test("a snippet that prints the clipboard waits for native's answer, then goes in with it", async () => {
  const note = withClipboard("§", "from another app");
  putSnippet(note.view, parseSnippet("> $CLIPBOARD\n\n${1:why}"), 0, 0);
  expect(note.shown()).toBe("§");
  await settled();
  expect(note.shown()).toBe("> from another app\n\n[why]");
});

test("a clipboard with Windows or old Mac line ends puts the fields after it where their text is", async () => {
  const note = withClipboard("§", "a\r\nb\rc");
  putSnippet(note.view, parseSnippet("> $CLIPBOARD\n\n${1:why} $1"), 0, 0);
  await settled();
  expect(note.shown()).toBe("> a\nb\nc\n\n[why] why");
  note.type("x");
  expect(note.shown()).toBe("> a\nb\nc\n\nx§ x");
});

test("a snippet that ends on a clipboard with Windows line ends still goes in", async () => {
  const note = withClipboard("§", "a\r\nb\r\n");
  putSnippet(note.view, parseSnippet("$CLIPBOARD$0"), 0, 0);
  await settled();
  expect(note.shown()).toBe("a\nb\n§");
});

test("a snippet with no clipboard in it goes in at once and asks native nothing", () => {
  let asked = 0;
  const note = editor("§");
  note.state = EditorState.create({
    doc: "",
    extensions: [snippets({ list: () => list, values: () => values, clipboard: () => ((asked += 1), Promise.resolve("x")) })],
  });
  putSnippet(note.view, parseSnippet("# $TITLE"), 0, 0);
  expect([note.shown(), asked]).toEqual(["# Plan§", 0]);
});

test("a clipboard that cannot be read prints nothing, and the rest of the snippet goes in", async () => {
  const note = withClipboard("§", new Error("no pasteboard"));
  putSnippet(note.view, parseSnippet("[$CLIPBOARD] ${1:x}"), 0, 0);
  await settled();
  expect(note.shown()).toBe("[] [x]");
});

test("a note that changed while the clipboard was read keeps its text", async () => {
  const note = withClipboard("§", "late");
  putSnippet(note.view, parseSnippet("$CLIPBOARD"), 0, 0);
  note.type("typed meanwhile");
  await settled();
  expect(note.shown()).toBe("typed meanwhile§");
});

test("the host is told when a snippet was dropped because the note changed, and not when it went in", async () => {
  let dropped = 0;
  const host = { list: () => list, values: () => values, clipboard: () => Promise.resolve("late"), dropped: () => (dropped += 1) };
  const note = editor("§");
  note.state = EditorState.create({ doc: "", extensions: [history(), snippets(host)] });
  putSnippet(note.view, parseSnippet("$CLIPBOARD"), 0, 0);
  await settled();
  expect([note.shown(), dropped]).toEqual(["late§", 0]);
  putSnippet(note.view, parseSnippet("[$CLIPBOARD]"), 0, 0);
  note.type("x");
  await settled();
  expect([note.shown(), dropped]).toEqual(["latex§", 1]);
});

test("a host with no way to read the clipboard prints what its values hold", () => {
  const note = editor("§");
  putSnippet(note.view, parseSnippet("[$CLIPBOARD]"), 0, 0);
  expect(note.shown()).toBe("[copied]§");
});

test("a snippet's variables print the host's values", () => {
  const note = editor("head§");
  note.run(expandTrigger);
  expect(note.shown()).toBe("# Plan, 2026-11-12§");
});

test("a snippet put in a list item keeps its later lines inside the item", () => {
  const note = editor("- §");
  insertSnippet(note.view, parseSnippet("${1:one}\n${2:two}"), 2, 2, values);
  expect(note.shown()).toBe("- [one]\n  two");
});

test("a field with choices offers them, and typing narrows them to those that start with it", () => {
  const note = editor(fence("fk§"));
  note.run(expandTrigger);
  const offered = (): unknown => {
    const result = choiceSource(new CompletionContext(note.state, note.state.selection.main.head, true));
    return result && { text: note.state.sliceDoc(result.from, result.to), labels: result.options.map((option) => option.label), filter: result.filter };
  };
  expect(offered()).toBeNull();
  for (let step = 0; step < 4; step += 1) note.run(nextField);
  expect(note.shown()).toBe(fence("CONSTRAINT fk_table_column FOREIGN KEY (column) REFERENCES other (id) ON DELETE [NO ACTION]"));
  expect(offered()).toEqual({ text: "NO ACTION", labels: ["NO ACTION", "CASCADE", "SET NULL", "RESTRICT"], filter: false });
  note.type("s");
  expect(offered()).toEqual({ text: "s", labels: ["SET NULL"], filter: false });
  note.type("x");
  expect(offered()).toBeNull();
});
