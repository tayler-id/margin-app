import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { formatChanges } from "./format-document";
import { editorLanguage } from "./syntax";

// M24.6: Format document takes away what means nothing and leaves the rest as written.

function formatted(text: string): string {
  const state = EditorState.create({ doc: text, extensions: [editorLanguage("all")] });
  ensureSyntaxTree(state, text.length, 5000);
  return state.update({ changes: formatChanges(state) }).state.doc.toString();
}
const untouched = (text: string): void => expect(formatted(text)).toBe(text);

test("spaces and tabs at the end of a line go, and a hard break keeps exactly two spaces", () => {
  expect(formatted("Title  \n\nA line with spaces   \nand tabs\t\n")).toBe("Title\n\nA line with spaces  \nand tabs\n");
  // Two spaces before a line that goes on are a break, and stay. A backslash break has nothing to take.
  untouched("One  \ntwo\\\nthree\n");
  expect(formatted("# Heading   \n\n- a   \n- b \t\n")).toBe("# Heading\n\n- a\n- b\n");
  expect(formatted("- item    \n  more  \n")).toBe("- item  \n  more\n");
  expect(formatted("> quote   \n> more \n")).toBe("> quote  \n> more\n");
  expect(formatted("| a | b |  \n| - | - |\n| 1 | 2 |\t\n")).toBe("| a | b |\n| - | - |\n| 1 | 2 |\n");
});

test("more than one blank line in a row is one, and a line of only spaces is a blank line", () => {
  expect(formatted("One\n\n\n\nTwo\n \n\t\nThree\n")).toBe("One\n\nTwo\n\nThree\n");
  untouched("One\n\nTwo\n\nThree\n");
  expect(formatted("- a\n\n\n- b\n")).toBe("- a\n\n- b\n");
});

test("the note starts with its first line and ends with one newline", () => {
  expect(formatted("\n\n# Title\n")).toBe("# Title\n");
  expect(formatted("One\n\n\n")).toBe("One\n");
  expect(formatted("One\n  \n")).toBe("One\n");
  expect(formatted("One")).toBe("One\n");
  untouched("One\n");
  // A note with nothing in it has nothing to format.
  untouched("");
  untouched("\n\n");
  expect(formatted("---\ntitle: A  \n---\n\n\n# T\n")).toBe("---\ntitle: A  \n---\n\n# T\n");
});

test("code, math, HTML and the front matter are left as written", () => {
  untouched("```\ncode  \n\n\n\nmore\t\n```\n");
  untouched("Text\n\n    indented code  \n\nMore\n");
  untouched("$$\nx = 1  \n\n\ny\n$$\n");
  untouched("<div>  \ntext  \n</div>\n");
  untouched("<pre>\nx  \n\n\n\ny\n</pre>\n");
  // A blank line ends a block of HTML such as a div, so blank lines after it are between two blocks.
  expect(formatted("<div>\n\n\n</div>\n")).toBe("<div>\n\n</div>\n");
  untouched("---\ntitle: A  \nlist:   \n---\n\nText\n");
  untouched("<!--\nkept  \n\n\n\nas written\n-->\n");
  // Code under a list item is code too.
  untouched("- item\n\n  ```\n  x  \n\n\n  y\n  ```\n");
  // What stands around them is still formatted.
  expect(formatted("Before  \n\n\n```\ncode  \n```\n\n\nAfter\t\n")).toBe("Before\n\n```\ncode  \n```\n\nAfter\n");
  expect(formatted("```\nlast  \n```")).toBe("```\nlast  \n```\n");
});

test("each change is the least that does it, so the rest of the note keeps its place", () => {
  const state = EditorState.create({ doc: "One  \n\n\n\nTwo\nThree", extensions: [editorLanguage("all")] });
  ensureSyntaxTree(state, state.doc.length, 5000);
  expect(formatChanges(state)).toEqual([
    { from: 3, to: 5, insert: "" },
    { from: 6, to: 8, insert: "" },
    { from: 18, to: 18, insert: "\n" },
  ]);
  const clean = EditorState.create({ doc: "One\n\nTwo\n", extensions: [editorLanguage("all")] });
  expect(formatChanges(clean)).toEqual([]);
});
