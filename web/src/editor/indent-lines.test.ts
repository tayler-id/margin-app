import { EditorSelection, EditorState, type Transaction } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";
import { expect, test } from "vitest";
import { indentLines, outdentLines } from "./indent-lines";
import { editorLanguage } from "./syntax";
import { rowFor, shiftTab, shiftTabRows, tab, tabRows } from "./tab";

/** A note with the selection from `«` to `»`, or the caret at `§`. `backward` puts the head at `«`. */
function note(marked: string, options: { backward?: boolean; readOnly?: boolean } = {}): EditorState {
  const caret = marked.indexOf("§");
  const from = caret >= 0 ? caret : marked.indexOf("«");
  const to = caret >= 0 ? caret : marked.indexOf("»") - 1;
  if (from < 0 || to < from) throw new Error(`no caret or selection in ${JSON.stringify(marked)}`);
  return EditorState.create({
    doc: marked.replace(/[«»§]/g, ""),
    selection: options.backward ? EditorSelection.range(to, from) : EditorSelection.range(from, to),
    extensions: [editorLanguage("all"), EditorState.readOnly.of(options.readOnly ?? false)],
  });
}

/** The note's text with its selection marked as `note` reads it. */
function marked(state: EditorState): string {
  const { from, to, empty } = state.selection.main;
  const text = state.doc.toString();
  return empty ? `${text.slice(0, from)}§${text.slice(from)}` : `${text.slice(0, from)}«${text.slice(from, to)}»${text.slice(to)}`;
}

/** Runs `command` and gives whether it took the key, the text after with its selection, and each transaction it sent. */
function press(command: Command, state: EditorState): { took: boolean; text: string; sent: Transaction[] } {
  const sent: Transaction[] = [];
  let after = state;
  const took = command({
    state,
    dispatch: (tr: Transaction) => {
      sent.push(tr);
      after = tr.state;
    },
  } as unknown as EditorView);
  return { took, text: marked(after), sent };
}

const afterTab = (text: string): string => press(tab, note(text)).text;
const afterShiftTab = (text: string): string => press(shiftTab, note(text)).text;

test("Tab over a selection that holds a line break puts a tab at the start of each line it touches", () => {
  expect(afterTab("«one\ntwo»")).toBe("\t«one\n\ttwo»");
  expect(afterTab("o«ne\ntw»o\nthree")).toBe("\to«ne\n\ttw»o\nthree");
  expect(afterTab("zero\n«one\ntwo\nthree»\nfour")).toBe("zero\n\t«one\n\ttwo\n\tthree»\nfour");
});

test("a last line the selection only reaches the start of is not indented", () => {
  expect(afterTab("«one\ntwo\n»three")).toBe("\t«one\n\ttwo\n»three");
  expect(afterTab("«one\n»two")).toBe("\t«one\n»two");
});

test("a line with no text gets nothing, with or without spaces on it", () => {
  expect(afterTab("«one\n\ntwo»")).toBe("\t«one\n\n\ttwo»");
  expect(afterTab("«one\n  \ntwo»")).toBe("\t«one\n  \n\ttwo»");
  expect(afterShiftTab("«\tone\n  \n\ttwo»")).toBe("«one\n  \ntwo»");
});

test("lines in a fenced block are indented like any others, and a > there is text", () => {
  expect(afterTab("```js\n«a\nb»\n```")).toBe("```js\n\t«a\n\tb»\n```");
  expect(afterTab("```\n«> a\n> b»\n```")).toBe("```\n\t«> a\n\t> b»\n```");
});

test("in a quote the tab goes after the quote's marks and the one space that follows them", () => {
  expect(afterTab("> «a\n> b»")).toBe("> \t«a\n> \tb»");
  expect(afterTab("«>a\n> > b\n>\n>  c»")).toBe("«>\ta\n> > \tb\n>\n> \t c»");
  expect(afterTab("> ```\n> «a\n> b»\n> ```")).toBe("> ```\n> \t«a\n> \tb»\n> ```");
});

test("a quoted last line is indented once the selection passes its first mark", () => {
  expect(afterTab("> «a\n> »b")).toBe("> \t«a\n> »\tb");
  expect(afterTab("> «a\n»> b")).toBe("> \t«a\n»> b");
});

test("Shift-Tab takes one level from each line: a tab, or spaces up to four columns", () => {
  expect(afterShiftTab("«\tone\n\ttwo»")).toBe("«one\ntwo»");
  expect(afterShiftTab("«    one\n  two\nthree»")).toBe("«one\ntwo\nthree»");
  expect(afterShiftTab("«      one\n\t\ttwo»")).toBe("«  one\n\ttwo»");
  expect(afterShiftTab("«  \tone\n   \ttwo\n    \tthree»")).toBe("«one\ntwo\n\tthree»");
  expect(afterShiftTab("«one\n\ttwo\n»\tthree")).toBe("«one\ntwo\n»\tthree");
});

test("Shift-Tab in a quote takes the level after the quote's marks", () => {
  expect(afterShiftTab("> «\ta\n>     b\n>\tc»")).toBe("> «a\n> b\n>c»");
});

test("Shift-Tab with nothing to take keeps the key and sends nothing", () => {
  const pressed = press(shiftTab, note("«one\ntwo»"));
  expect(pressed).toEqual({ took: true, text: "«one\ntwo»", sent: [] });
  const blank = press(tab, note("«\n\n»"));
  expect(blank).toEqual({ took: true, text: "«\n\n»", sent: [] });
});

test("the selection stays on the text it held, and one made backward keeps its head at its start", () => {
  const state = press(tab, note("o«ne\ntw»o", { backward: true })).sent[0]?.state;
  expect(state?.selection.main.head).toBe(2);
  expect(state?.selection.main.anchor).toBe(8);
  const back = press(shiftTab, note("\to«ne\n\ttw»o", { backward: true })).sent[0]?.state;
  expect(back?.selection.main.head).toBe(1);
  expect(back?.selection.main.anchor).toBe(6);
});

test("each press is one change that undo takes back whole, named as an indent or a dedent", () => {
  const more = press(tab, note("«one\ntwo»")).sent;
  expect(more.length).toBe(1);
  expect(more[0]?.isUserEvent("indent")).toBe(true);
  const less = press(shiftTab, note("«\tone\n\ttwo»")).sent;
  expect(less.length).toBe(1);
  expect(less[0]?.isUserEvent("delete.dedent")).toBe(true);
});

test("the row takes a selection that holds a line break, after the list row and before typing a tab", () => {
  const names = (state: EditorState): string[] => tabRows.filter((row) => row.applies(state)).map((row) => row.name);
  expect(names(note("«one\ntwo»"))).toEqual(["selectedLines", "typeTab"]);
  expect(names(note("«one\n»two"))).toEqual(["selectedLines", "typeTab"]);
  expect(names(note("one «two» three"))).toEqual(["typeTab"]);
  expect(names(note("one§\ntwo"))).toEqual(["typeTab"]);
  expect(names(note("- a\n«- b\n- c»"))).toEqual(["listItem", "selectedLines", "typeTab"]);
  expect(rowFor(shiftTabRows, note("«one\ntwo»"))?.name).toBe("selectedLines");
});

test("a selection within one line is typed over, and a list's items still nest", () => {
  expect(afterTab("one «two» three")).toBe("one \t§ three");
  expect(afterTab("- a\n«- b\n- c»")).toBe("- a\n  «- b\n  - c»");
  expect(afterShiftTab("1. a\n«   1. b\n   2. c»")).toBe("1. a\n«2. b\n3. c»");
});

test("a read-only note is left alone and the key passes on", () => {
  expect(press(tab, note("«one\ntwo»", { readOnly: true }))).toEqual({ took: false, text: "«one\ntwo»", sent: [] });
  expect(press(shiftTab, note("«\tone\n\ttwo»", { readOnly: true }))).toEqual({ took: false, text: "«\tone\n\ttwo»", sent: [] });
});

test("called with a caret or a selection within a line, the commands decline", () => {
  for (const command of [indentLines, outdentLines]) {
    expect(press(command, note("§\tone\ntwo"))).toEqual({ took: false, text: "§\tone\ntwo", sent: [] });
    expect(press(command, note("\t«one»\ntwo"))).toEqual({ took: false, text: "\t«one»\ntwo", sent: [] });
  }
});
