import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { blockAt, blockChanges, menuKinds } from "./block-menu";
import { editorLanguage } from "./syntax";

// M33.4: the selection popover's block menu names the caret's block and changes it, as the slash
// menu's rows do, by rewriting each line's prefix and keeping its indent.

function parsed(text: string) {
  const state = EditorState.create({ doc: text, selection: EditorSelection.single(0), extensions: [editorLanguage("all")] });
  ensureSyntaxTree(state, text.length, 5000);
  return state;
}

const apply = (text: string, kind: Parameters<typeof blockChanges>[3], from = 0, to = text.length) => {
  const state = parsed(text);
  return state.update({ changes: blockChanges(state, from, to, kind) }).state.doc.toString();
};

test("the block menu names the block the caret is in", () => {
  const note = "Plain words\n\n# One\n\n## Two\n\n### Three\n\n- bullet\n\n1. numbered\n\n- [ ] task\n\n> quote\n\n```\ncode\n```\n";
  const state = parsed(note);
  const at = (text: string) => blockAt(state, note.indexOf(text));
  expect(["Plain", "One", "Two", "Three", "bullet", "numbered", "task", "quote", "code"].map(at)).toEqual(["text", "heading1", "heading2", "heading3", "bullet", "numbered", "task", "quote", "code"]);
});

test("each kind rewrites the prefix of each line it covers, keeping the text and the indent", () => {
  expect(apply("word", "heading2")).toBe("## word");
  expect(apply("## Title", "text")).toBe("Title");
  expect(apply("- item", "task")).toBe("- [ ] item");
  expect(apply("- [x] done", "bullet")).toBe("- done");
  expect(apply("> said", "numbered")).toBe("1. said");
  expect(apply("a\nb", "numbered")).toBe("1. a\n2. b");
  expect(apply("one\ntwo", "quote")).toBe("> one\n> two");
  expect(apply("  - nested", "task")).toBe("  - [ ] nested");
  expect(apply("### Deep", "heading1")).toBe("# Deep");
});

test("only the lines the selection touches change", () => {
  expect(apply("first\nsecond\nthird", "bullet", 7, 9)).toBe("first\n- second\nthird");
});

test("a selection that ends at a line's start leaves that line alone, as Shift and Down and a triple-click make one", () => {
  expect(apply("First words\n- item one", "heading2", 0, 12)).toBe("## First words\n- item one");
  expect(apply("First words\n- item one", "heading2", 12, 12)).toBe("First words\n## item one");
});

test("table rows and a thematic break keep their text, and a Setext heading becomes the kind chosen without its underline", () => {
  expect(apply("words\n\n| a | b |\n| - | - |\n| 1 | 2 |", "quote")).toBe("> words\n\n| a | b |\n| - | - |\n| 1 | 2 |");
  expect(apply("para\n\n* * *\n\nmore", "bullet")).toBe("- para\n\n* * *\n\n- more");
  expect(apply("Title\n=====", "heading2")).toBe("## Title");
  expect(apply("Title\n-----\n\nafter", "text", 0, 3)).toBe("Title\n\nafter");
});

test("a blank line in the selection stays blank, and the numbers count the lines that change", () => {
  expect(apply("a\n\nb", "bullet")).toBe("- a\n\n- b");
  expect(apply("a\n\nb", "numbered")).toBe("1. a\n\n2. b");
});

test("the menu lists Heading 1 to 3, and a deeper heading's own level while the caret is in one", () => {
  expect(menuKinds("text")).toEqual(["text", "heading1", "heading2", "heading3", "bullet", "numbered", "task", "quote", "code"]);
  expect(menuKinds("heading5")).toEqual(["text", "heading1", "heading2", "heading3", "heading5", "bullet", "numbered", "task", "quote", "code"]);
});
