import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { outsideMarks } from "./edges";
import { editorLanguage } from "./syntax";

// M24.5: where a click lands when the marks around it are hidden. `|` in a line is the place
// clicked, and the answer is the line with `|` where the caret goes.

function landed(line: string): string {
  const pos = line.indexOf("|");
  const text = line.replace("|", "");
  const state = EditorState.create({ doc: text, extensions: [editorLanguage("all")] });
  ensureSyntaxTree(state, text.length, 5000);
  const at = outsideMarks(state, pos);
  return `${text.slice(0, at)}|${text.slice(at)}`;
}

test("the end of a link's text is after the link, and its start is before it", () => {
  expect(landed("A [link|](https://example.com) then")).toBe("A [link](https://example.com)| then");
  expect(landed("A [|link](https://example.com) then")).toBe("A |[link](https://example.com) then");
  expect(landed("A [li|nk](https://example.com) then")).toBe("A [li|nk](https://example.com) then");
  expect(landed("A [link][ref|] then\n\n[ref]: https://example.com")).toBe("A [link][ref|] then\n\n[ref]: https://example.com");
  // Brackets with no target are text the note shows, so nothing is hidden beside them.
  expect(landed("A [TOC|] here")).toBe("A [TOC|] here");
});

test("the same holds for code, bold, italic, struck and marked text", () => {
  expect(landed("Some `code|` here")).toBe("Some `code`| here");
  expect(landed("Some `|code` here")).toBe("Some |`code` here");
  expect(landed("Bold **strong|** words")).toBe("Bold **strong**| words");
  expect(landed("Bold **|strong** words")).toBe("Bold |**strong** words");
  expect(landed("An *em|* word")).toBe("An *em*| word");
  expect(landed("A ~~|struck~~ word")).toBe("A |~~struck~~ word");
  expect(landed("A ==marked|== word")).toBe("A ==marked==| word");
});

test("marks inside marks are all left behind, and the gap between two spans is between them", () => {
  expect(landed("**[link|](https://example.com)** x")).toBe("**[link](https://example.com)**| x");
  expect(landed("**[|link](https://example.com)** x")).toBe("|**[link](https://example.com)** x");
  expect(landed("**a|**_b_ x")).toBe("**a**|_b_ x");
  expect(landed("**a**_|b_ x")).toBe("**a**|_b_ x");
  expect(landed("`a|`**b** x")).toBe("`a`|**b** x");
  expect(landed("***both|*** x")).toBe("***both***| x");
});

test("a wikilink's name is left the same way, with its alias", () => {
  expect(landed("See [[Note|]] now")).toBe("See [[Note]]| now");
  expect(landed("See [[|Note]] now")).toBe("See |[[Note]] now");
});

test("a place beside no hidden mark stays, and so does the start of a heading's or an item's text", () => {
  expect(landed("Plain |words here")).toBe("Plain |words here");
  expect(landed("# |Title")).toBe("# |Title");
  expect(landed("- |item")).toBe("- |item");
  expect(landed("> |quoted")).toBe("> |quoted");
  expect(landed("- [ ] |task")).toBe("- [ ] |task");
  expect(landed("|")).toBe("|");
});
