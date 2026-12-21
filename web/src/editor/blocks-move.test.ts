import { EditorSelection, EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { moveBlock } from "./sections";
import { editorLanguage } from "./syntax";

// M24.2: Move block up and Move block down move the block at the caret past the block beside it.

/** The note and the caret after the move, with the caret written as a "|". Null when nothing moved. */
function moved(text: string, at: string, direction: "up" | "down", readOnly = false): string | null {
  const caret = text.indexOf(at);
  if (caret < 0) throw new Error(`no ${at} in the note`);
  const state = EditorState.create({ doc: text, selection: EditorSelection.cursor(caret + 1), extensions: [editorLanguage("all"), EditorState.readOnly.of(readOnly)] });
  const spec = moveBlock(state, direction);
  if (spec === null) return null;
  const next = state.update(spec).state;
  const head = next.selection.main.head;
  const after = next.doc.toString();
  return `${after.slice(0, head)}|${after.slice(head)}`;
}

test("a paragraph moves past the paragraph beside it, with the caret where it was in it", () => {
  const note = "One.\n\nTwo.\n\nThree.\n";
  expect(moved(note, "One", "down")).toBe("Two.\n\nO|ne.\n\nThree.\n");
  expect(moved(note, "Three", "up")).toBe("One.\n\nT|hree.\n\nTwo.\n");
  // The first block has nothing above it, and the last nothing below.
  expect(moved(note, "One", "up")).toBeNull();
  expect(moved(note, "Three", "down")).toBeNull();
  // A note that ends with no newline still does.
  expect(moved("One.\n\nTwo.", "One", "down")).toBe("Two.\n\nO|ne.");
  // The end of a line is still in its paragraph.
  expect(moved("One.\n\nTwo.\n", ".\n\nTwo", "down")).toBe("Two.\n\nOne.|\n");
  // A paragraph of several lines moves whole, from any of its lines.
  expect(moved("First\nsecond line.\n\nTwo.\n", "second", "down")).toBe("Two.\n\nFirst\ns|econd line.\n");
});

test("a code block, a table and a quote each move whole", () => {
  expect(moved("Intro.\n\n```js\nconst x = 1;\n```\n\nEnd.\n", "const", "up")).toBe("```js\nc|onst x = 1;\n```\n\nIntro.\n\nEnd.\n");
  expect(moved("| a |\n| - |\n| 1 |\n\nPara.\n", "1 |", "down")).toBe("Para.\n\n| a |\n| - |\n| 1| |\n");
  expect(moved("> quoted\n> words\n\nPara.\n", "words", "down")).toBe("Para.\n\n> quoted\n> w|ords\n");
  // A blank line inside a code block is in the block.
  expect(moved("Intro.\n\n```\na\n\nb\n```\n", "\n\nb", "up")).toBe("```\na\n|\nb\n```\n\nIntro.\n");
});

test("a list item moves within its list, with what is nested under it, and never out of the list", () => {
  const list = "- one\n- two\n- three\n";
  expect(moved(list, "two", "up")).toBe("- t|wo\n- one\n- three\n");
  expect(moved(list, "two", "down")).toBe("- one\n- three\n- t|wo\n");
  expect(moved(list, "one", "up")).toBeNull();
  expect(moved(list + "\nAfter.\n", "three", "down")).toBeNull();
  expect(moved("- a\n  - a1\n- b\n", "a\n", "down")).toBe("- b\n- a|\n  - a1\n");
  // A nested item's list is the one it is in, and it has no other item there.
  expect(moved("- a\n  - a1\n- b\n", "a1", "up")).toBeNull();
  expect(moved("- a\n  - a1\n  - a2\n- b\n", "a2", "up")).toBe("- a\n  - a|2\n  - a1\n- b\n");
  // A task's box goes with its words.
  expect(moved("- [ ] buy\n- [x] sell\n", "sell", "up")).toBe("- [x] s|ell\n- [ ] buy\n");
  // In a numbered list the numbers stay in order and the words move.
  expect(moved("1. one\n2. two\n3. three\n", "two", "up")).toBe("1. t|wo\n2. one\n3. three\n");
  // Numbers of two widths would leave the lines under them out of line, so each goes with its words.
  expect(moved("9. nine\n10. ten\n", "ten", "up")).toBe("10. t|en\n9. nine\n");
  // The last item ends with its list, and what follows the list stays where it is.
  expect(moved("- one\n- two\n\nAfter.\n", "two", "up")).toBe("- t|wo\n- one\n\nAfter.\n");
});

test("a block moves past a heading, and on a heading the block is its section", () => {
  const note = "# A\n\nText a.\n\n# B\n\nText b.\n";
  expect(moved(note, "Text b", "up")).toBe("# A\n\nText a.\n\nT|ext b.\n\n# B\n");
  expect(moved(note, "# B", "up")).toBe("#| B\n\nText b.\n\n# A\n\nText a.\n");
  expect(moved(note, "# A", "down")).toBe("# B\n\nText b.\n\n#| A\n\nText a.\n");
});

test("nothing moves from a blank line, in a read-only note, or over the front matter", () => {
  expect(moved("One.\n\n\nTwo.\n", "\n\nTwo", "down")).toBeNull();
  expect(moved("One.\n\nTwo.\n", "One", "down", true)).toBeNull();
  expect(moved("---\ntitle: A\n---\n\nOne.\n\nTwo.\n", "One", "up")).toBeNull();
  expect(moved("---\ntitle: A\n---\n\nOne.\n\nTwo.\n", "One", "down")).toBe("---\ntitle: A\n---\n\nTwo.\n\nO|ne.\n");
  // The front matter itself is no block to move, in YAML or in TOML.
  expect(moved("---\ntitle: A\n---\n\nOne.\n", "title", "down")).toBeNull();
  expect(moved('+++\ntitle = "A"\n+++\n\nOne.\n', "One", "up")).toBeNull();
});
