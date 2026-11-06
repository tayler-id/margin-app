import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { hiddenMarks, type Mark, marksIn } from "./marks";
import { editorLanguage } from "./syntax";

function parsed(text: string, selection = EditorSelection.single(text.length)) {
  const state = EditorState.create({ doc: text, selection, extensions: [EditorState.allowMultipleSelections.of(true), editorLanguage("all")] });
  const tree = ensureSyntaxTree(state, text.length, 5000);
  if (!tree) throw new Error("the parse did not finish");
  return { state, marks: marksIn(tree, state.doc, [{ from: 0, to: text.length }]) };
}

const read = (text: string, marks: readonly Mark[]) => marks.map(({ from, to, kind }) => [kind, text.slice(from, to)]);

for (const [text, expected] of [
  ["An *italic* word", [["emphasis", "*"], ["emphasis", "*"]]],
  ["An _italic_ word", [["emphasis", "_"], ["emphasis", "_"]]],
  ["A **bold** word", [["strong", "**"], ["strong", "**"]]],
  ["A __bold__ word", [["strong", "__"], ["strong", "__"]]],
  ["***both***", [["emphasis", "*"], ["strong", "**"], ["strong", "**"], ["emphasis", "*"]]],
  ["**a *b* c**", [["strong", "**"], ["emphasis", "*"], ["emphasis", "*"], ["strong", "**"]]],
  ["A ~~struck~~ word", [["strike", "~~"], ["strike", "~~"]]],
  ["A ~single~ word", [["strike", "~"], ["strike", "~"]]],
  ["A ==marked== word", [["highlight", "=="], ["highlight", "=="]]],
  ["Some `code` here", [["code", "`"], ["code", "`"]]],
  ["Some ``co`de`` here", [["code", "``"], ["code", "``"]]],
  ["`*not emphasis*`", [["code", "`"], ["code", "`"]]],
  ["# One", [["heading", "# "]]],
  ["###   Three", [["heading", "###   "]]],
  ["## Two ##", [["heading", "## "], ["heading", " ##"]]],
  ["[text](https://example.com)", [["linkTarget", "["], ["linkTarget", "](https://example.com)"]]],
  ['[text](https://example.com "Title")', [["linkTarget", "["], ["linkTarget", '](https://example.com "Title")']]],
  ["[text][ref]\n\n[ref]: https://example.com", [["linkTarget", "["], ["linkTarget", "][ref]"]]],
  ["[**bold** link](a.md)", [["linkTarget", "["], ["strong", "**"], ["strong", "**"], ["linkTarget", "](a.md)"]]],
  ["- item", [["bullet", "-"]]],
  ["* item", [["bullet", "*"]]],
  ["+ item", [["bullet", "+"]]],
  ["- one\n  - two", [["bullet", "-"], ["bullet", "-"]]],
  ["1. item", [["number", "1."]]],
  ["12) item", [["number", "12)"]]],
  ["- [ ] open", [["taskBullet", "- "], ["task", "[ ]"]]],
  ["- [x] done", [["taskBullet", "- "], ["task", "[x]"]]],
  ["* [X] done", [["taskBullet", "* "], ["task", "[X]"]]],
  ["1. [ ] open", [["number", "1."], ["task", "[ ]"]]],
  ["> quote", [["quote", "> "]]],
  [">tight", [["quote", ">"]]],
  ["> > nested", [["quote", "> "], ["quote", "> "]]],
  ["> - item", [["quote", "> "], ["bullet", "-"]]],
  ["---", [["rule", "---"]]],
  ["***", [["rule", "***"]]],
  ["___", [["rule", "___"]]],
  ["![alt](image.png)", [["image", "![alt](image.png)"]]],
  ["![[image.png]]", [["image", "![[image.png]]"]]],
  ["See [[Note]] here", [["wikiBrackets", "[["], ["wikiBrackets", "]]"]]],
  ["See [[Note|alias]] here", [["wikiBrackets", "[[Note|"], ["wikiBrackets", "]]"]]],
] as const) {
  test(`marksIn finds the marks of ${JSON.stringify(text)}`, () => {
    expect(read(text, parsed(text).marks)).toEqual(expected);
  });
}

for (const text of [
  "Plain text",
  "##",
  "## ",
  "Title\n=====",
  "Title\n-----",
  "[TOC]",
  "[shortcut]",
  "[!TIP]",
  "<https://example.com>",
  "https://example.com",
  "```\n*not emphasis*\n```",
  "    *indented code*",
  "---\ntitle: *front matter*\n---",
  "2 * 3 * 4",
  "[ ] no list",
  "![remote](https://example.com/a.png)",
  "![[Another note]]",
] as const) {
  test(`marksIn leaves ${JSON.stringify(text)} alone`, () => {
    expect(read(text, parsed(text).marks)).toEqual([]);
  });
}

test("marksIn hides a remote image's source only when remote images load", () => {
  const text = "![remote](https://example.com/a.png)";
  const { state } = parsed(text);
  const tree = ensureSyntaxTree(state, text.length, 5000);
  if (!tree) throw new Error("the parse did not finish");
  expect(read(text, marksIn(tree, state.doc, [{ from: 0, to: text.length }], true))).toEqual([["image", text]]);
});

test("marksIn gives each mark its 1-based line", () => {
  expect(parsed("*a*\n\n**b**").marks.map(({ line }) => line)).toEqual([1, 1, 3, 3]);
});

test("marksIn reads only the ranges it is given", () => {
  const text = "*a*\n\n*b*\n\n*c*";
  const { state } = parsed(text);
  const tree = ensureSyntaxTree(state, text.length, 5000);
  if (!tree) throw new Error("the parse did not finish");
  expect(marksIn(tree, state.doc, [{ from: 5, to: 8 }]).map(({ line }) => line)).toEqual([3, 3]);
});

const three = "*a*\n\n*b*\n\n*c*";

test("hiddenMarks keeps every mark but the caret's line", () => {
  for (const [caret, lines] of [
    [1, [3, 3, 5, 5]],
    [6, [1, 1, 5, 5]],
    [11, [1, 1, 3, 3]],
    [4, [1, 1, 3, 3, 5, 5]],
  ] as const) {
    const { state, marks } = parsed(three, EditorSelection.single(caret));
    expect(hiddenMarks(marks, state.selection, state.doc).map(({ line }) => line)).toEqual(lines);
  }
});

test("hiddenMarks shows a selection's two end lines and hides the lines between them", () => {
  const { state, marks } = parsed(three, EditorSelection.single(1, 11));
  expect(hiddenMarks(marks, state.selection, state.doc).map(({ line }) => line)).toEqual([3, 3]);
});

test("hiddenMarks shows every cursor's line", () => {
  const { state, marks } = parsed(three, EditorSelection.create([EditorSelection.cursor(1), EditorSelection.cursor(11)]));
  expect(hiddenMarks(marks, state.selection, state.doc).map(({ line }) => line)).toEqual([3, 3]);
});

test("hiddenMarks shows the lines it is told to, for find's matches", () => {
  const { state, marks } = parsed(three, EditorSelection.single(1));
  expect(hiddenMarks(marks, state.selection, state.doc, new Set([5])).map(({ line }) => line)).toEqual([3, 3]);
});

// A plugin may not replace a line break (M12b-P1-1).
for (const text of ["![a diagram of\nthe flow](flow.png)", '[docs](https://x.test "first\nsecond")', '![a](b.png "first\nsecond")', "a *b\nc* d", "a [b\nc](d.md) e"]) {
  test(`no mark crosses a line break in ${JSON.stringify(text)}`, () => {
    const { state, marks } = parsed(text);
    const crossing = marks.filter(({ from, to }) => state.doc.lineAt(from).number !== state.doc.lineAt(to).number);
    expect(crossing.map(({ from, to, kind }) => [kind, text.slice(from, to)])).toEqual([]);
  });
}

test("a link whose target crosses a line keeps both its halves in view", () => {
  const text = '[docs](https://x.test "first\nsecond")';
  expect(read(text, parsed(text).marks)).toEqual([]);
});
