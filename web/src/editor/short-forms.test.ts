import { history, undo } from "@codemirror/commands";
import { EditorSelection, EditorState, Transaction, type TransactionSpec } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { expect, test } from "vitest";
import type { Snippet } from "../snippets/builtin";
import { parseSnippet } from "../snippets/parse";
import { cheatSections } from "./cheat-sheet";
import { expandTrigger, nextField, snippetActive, snippets, triggerAt } from "./snippets";
import { editorLanguage } from "./syntax";

// Margin's own prose short forms (M39.17): a word that starts with ; and Tab after it.

const values = { TITLE: "Plan", DATE: "2026-11-16", TIME: "09:30", CLIPBOARD: "" };

interface Editor {
  state: EditorState;
  readonly view: EditorView;
  readonly shown: () => string;
  readonly run: (command: Command) => boolean;
  readonly type: (text: string) => void;
}

/** A note with the caret at `§`, and the user's own snippets in `mine`. */
function editor(before: string, mine: readonly Snippet[] = []): Editor {
  const at = before.indexOf("§");
  if (at < 0) throw new Error(`no caret in ${JSON.stringify(before)}`);
  const made: Editor = {
    state: EditorState.create({
      doc: before.replace("§", ""),
      selection: EditorSelection.cursor(at),
      extensions: [editorLanguage("all"), history(), snippets({ list: () => mine, values: () => values })],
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

test(";table puts in a table of two columns and two rows with the first heading selected", () => {
  const note = editor("Plan\n\n;table§");
  expect(note.run(expandTrigger)).toBe(true);
  expect(note.shown()).toBe("Plan\n\n| [Column 1] | Column 2 |\n| --- | --- |\n|  |  |\n|  |  |");
});

test(";table3x1 takes its size, and Tab steps through the headings to the first cell", () => {
  const note = editor(";table3x1§");
  note.run(expandTrigger);
  note.type("Name");
  note.run(nextField);
  note.type("Email");
  note.run(nextField);
  note.type("Role");
  note.run(nextField);
  expect(note.shown()).toBe("| Name | Email | Role |\n| --- | --- | --- |\n| § |  |  |");
  expect(snippetActive(note.state)).toBe(false);
});

test(";table4 has four columns and two rows", () => {
  const note = editor(";table4§");
  note.run(expandTrigger);
  expect(note.state.doc.toString()).toBe("| Column 1 | Column 2 | Column 3 | Column 4 |\n| --- | --- | --- | --- |\n|  |  |  |  |\n|  |  |  |  |");
});

test(";task3, ;ul2 and ;ol3 put in that many items, and Tab moves down them", () => {
  const tasks = editor(";task3§");
  tasks.run(expandTrigger);
  expect(tasks.shown()).toBe("- [ ] §\n- [ ] \n- [ ] ");
  tasks.type("Milk");
  tasks.run(nextField);
  tasks.type("Eggs");
  tasks.run(nextField);
  expect(tasks.shown()).toBe("- [ ] Milk\n- [ ] Eggs\n- [ ] §");
  expect(snippetActive(tasks.state)).toBe(false);

  const bullets = editor(";ul2§");
  bullets.run(expandTrigger);
  expect(bullets.shown()).toBe("- §\n- ");

  const numbered = editor(";ol3§");
  numbered.run(expandTrigger);
  expect(numbered.shown()).toBe("1. §\n2. \n3. ");
});

test("a short form inside an indented line indents the lines it adds", () => {
  const note = editor("- Shop\n  ;task2§");
  note.run(expandTrigger);
  expect(note.shown()).toBe("- Shop\n  - [ ] §\n  - [ ] ");
});

test(";task is one open task", () => {
  const note = editor("Today ;task§");
  note.run(expandTrigger);
  expect(note.shown()).toBe("Today - [ ] §");
});

test(";link and ;img select the text first, then the address", () => {
  const link = editor(";link§");
  link.run(expandTrigger);
  expect(link.shown()).toBe("[[text]](https://)");
  link.type("Margin");
  link.run(nextField);
  expect(link.shown()).toBe("[Margin]([https://])");
  link.type("https://example.com");
  link.run(nextField);
  expect(link.shown()).toBe("[Margin](https://example.com)§");

  const image = editor(";img§");
  image.run(expandTrigger);
  expect(image.shown()).toBe("![[alt text]](image.png)");
});

test(";code, ;callout and ;math put in their blocks", () => {
  const code = editor(";code§");
  code.run(expandTrigger);
  expect(code.shown()).toBe("```[js]\n\n```");
  code.run(nextField);
  expect(code.shown()).toBe("```js\n§\n```");

  const callout = editor(";callout§");
  callout.run(expandTrigger);
  expect(callout.shown()).toBe("> [![note]] Title\n> ");

  const math = editor(";math§");
  math.run(expandTrigger);
  expect(math.shown()).toBe("$$\n§\n$$");
});

test(";date and ;time print the date and time", () => {
  const date = editor("Due ;date§");
  date.run(expandTrigger);
  expect(date.shown()).toBe("Due 2026-11-16§");
  const time = editor(";time§");
  time.run(expandTrigger);
  expect(time.shown()).toBe("09:30§");
});

test(";fm writes front matter on a note's first line, and nowhere else", () => {
  const first = editor(";fm§\nText");
  first.run(expandTrigger);
  expect(first.shown()).toBe("---\ntags: [§]\n---\n\nText");
  expect(triggerAt(editor("Text\n;fm§").state)).toBeNull();
  expect(triggerAt(editor("x ;fm§").state)).toBeNull();
});

test("a short form needs its own word, prose around it, and a size Margin puts in", () => {
  const none = [
    "a;table§",
    "```js\n;table§\n```",
    "$$\n;math§\n$$",
    ";table13x2§",
    ";table2x51§",
    ";table0x2§",
    ";task51§",
    ";task0§",
    ";task03§",
    ";ul§",
    ";tables§",
  ];
  expect(none.filter((text) => triggerAt(editor(text).state) !== null)).toEqual([]);
  expect(triggerAt(editor(";table12x50§").state)?.from).toBe(0);
  expect(triggerAt(editor(";task50§").state)?.from).toBe(0);
});

test("⌘Z after a short form brings the short form back", () => {
  const note = editor(";task3§");
  note.run(expandTrigger);
  note.run(undo);
  expect(note.shown()).toBe(";task3§");
});

test("a snippet of the user's with the same trigger takes it", () => {
  const mine: Snippet = { name: "Mine", trigger: ";task", parts: parseSnippet("TODO $0"), scope: "prose" };
  const note = editor(";task§", [mine]);
  note.run(expandTrigger);
  expect(note.shown()).toBe("TODO §");
});

test("Short Forms Cheat Sheet shows each short form with the text Tab gives", () => {
  const sheet = cheatSections("shortforms");
  expect(sheet.map(({ title }) => title)).toEqual(["Tables", "Lists and tasks", "Links", "Blocks", "Date and time"]);
  expect(sheet[0]?.rows[1]).toEqual({ said: ";table3x2", gives: "| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |", note: "Columns by rows, up to 12 by 50" });
  expect(sheet[1]?.rows.map(({ said }) => said)).toEqual([";task", ";task3", ";ul3", ";ol3"]);
  expect(sheet[4]?.rows[0]?.gives).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});
