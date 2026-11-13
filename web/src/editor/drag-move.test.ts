import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { moveTo, siblingsAt } from "./sections";
import { editorLanguage } from "./syntax";

// M24.61: what a drop does. The block that holds `at` goes to stand before its sibling number
// `gap`, or after the last when `gap` is their number.

function dropped(text: string, at: string, gap: number, readOnly = false): string | null {
  const pos = text.indexOf(at);
  if (pos < 0) throw new Error(`no ${at} in the note`);
  const state = EditorState.create({ doc: text, extensions: [editorLanguage("all"), EditorState.readOnly.of(readOnly)] });
  const siblings = siblingsAt(state, pos + 1);
  const spec = siblings && moveTo(state, siblings, gap);
  return spec ? state.update(spec).state.doc.toString() : null;
}

const four = "One.\n\nTwo.\n\nThree.\n\nFour.\n";

test("a block dropped among the note's blocks stands where it was dropped, and the others close up", () => {
  expect(dropped(four, "One", 3)).toBe("Two.\n\nThree.\n\nOne.\n\nFour.\n");
  expect(dropped(four, "One", 4)).toBe("Two.\n\nThree.\n\nFour.\n\nOne.\n");
  expect(dropped(four, "Four", 0)).toBe("Four.\n\nOne.\n\nTwo.\n\nThree.\n");
  expect(dropped(four, "Three", 1)).toBe("One.\n\nThree.\n\nTwo.\n\nFour.\n");
  // Dropped where it stands, on either side of itself, nothing moves. Nor outside the blocks.
  expect(dropped(four, "Two", 1)).toBeNull();
  expect(dropped(four, "Two", 2)).toBeNull();
  expect(dropped(four, "Two", 5)).toBeNull();
  expect(dropped(four, "Two", -1)).toBeNull();
  // A note that ends with no newline still does.
  expect(dropped("One.\n\nTwo.", "Two", 0)).toBe("Two.\n\nOne.");
  expect(dropped(four, "One", 3, true)).toBeNull();
});

test("the siblings are the blocks the block at the pointer can change places with, and which of them it is", () => {
  const spans = (text: string, at: string) => {
    const state = EditorState.create({ doc: text, extensions: [editorLanguage("all")] });
    const found = siblingsAt(state, text.indexOf(at) + 1);
    return found && { index: found.index, texts: found.spans.map(({ from, to }) => text.slice(from, to)) };
  };
  expect(spans(four, "Three")).toEqual({ index: 2, texts: ["One.\n\n", "Two.\n\n", "Three.\n\n", "Four.\n"] });
  // A list item's siblings are the items of its list, and the list's last item ends with the list.
  expect(spans("Intro.\n\n- a\n  - a1\n- b\n\nEnd.\n", "b")).toEqual({ index: 1, texts: ["- a\n  - a1\n", "- b\n"] });
  // The front matter is no block, so nothing can be dropped above it.
  expect(spans("---\nt: 1\n---\n\nOne.\n\nTwo.\n", "Two")).toEqual({ index: 1, texts: ["One.\n\n", "Two.\n"] });
  expect(spans("---\nt: 1\n---\n\nOne.\n", "t: 1")).toBeNull();
  // On a heading the siblings are the sections of its level under the same heading above.
  const nested = "# A\n\nintro\n\n## A1\n\none\n\n## A2\n\ntwo\n\n# B\n\n## B1\n\nb\n";
  expect(spans(nested, "## A2")).toEqual({ index: 1, texts: ["## A1\n\none\n\n", "## A2\n\ntwo\n\n"] });
  expect(spans(nested, "# B")).toEqual({ index: 1, texts: ["# A\n\nintro\n\n## A1\n\none\n\n## A2\n\ntwo\n\n", "# B\n\n## B1\n\nb\n"] });
  expect(spans("One.\n\n\nTwo.\n", "\n\nTwo")).toBeNull();
});

test("a section dropped among its sibling sections goes whole, with the sections under it", () => {
  const note = "# A\n\na\n\n# B\n\n## B1\n\nb\n\n# C\n\nc\n";
  expect(dropped(note, "# C", 0)).toBe("# C\n\nc\n\n# A\n\na\n\n# B\n\n## B1\n\nb\n");
  expect(dropped(note, "# A", 3)).toBe("# B\n\n## B1\n\nb\n\n# C\n\nc\n\n# A\n\na\n");
});

test("in a numbered list the numbers stay in order whatever the distance, when they are of one width", () => {
  expect(dropped("1. one\n2. two\n3. three\n4. four\n", "four", 0)).toBe("1. four\n2. one\n3. two\n4. three\n");
  expect(dropped("1. one\n2. two\n3. three\n4. four\n", "one", 3)).toBe("1. two\n2. three\n3. one\n4. four\n");
  expect(dropped("- a\n  - a1\n- b\n- c\n", "c", 0)).toBe("- c\n- a\n  - a1\n- b\n");
  expect(dropped("8. eight\n9. nine\n10. ten\n", "ten", 0)).toBe("10. ten\n8. eight\n9. nine\n");
});
