import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { embedPath, imagesIn } from "./inline-images";
import { editorLanguage } from "./syntax";

function images(text: string, noteId = "Note.md", remote = false) {
  const state = EditorState.create({ doc: text, extensions: [editorLanguage("all")] });
  const tree = ensureSyntaxTree(state, text.length, 5000);
  if (!tree) throw new Error("the parse did not finish");
  return imagesIn(tree, state.doc, [{ from: 0, to: text.length }], noteId, remote);
}

const read = (text: string, noteId?: string, remote?: boolean) => images(text, noteId, remote).map(({ path, url }) => [path, url]);

for (const [text, noteId, expected] of [
  ["![alt](a.png)", "Note.md", [["a.png", "margin-file:///a.png"]]],
  ["![alt](attachments/a%20b.png)", "Note.md", [["attachments/a%20b.png", "margin-file:///attachments/a%20b.png"]]],
  ["![alt](../attachments/a.png)", "Journal/Note.md", [["../attachments/a.png", "margin-file:///attachments/a.png"]]],
  ['![alt](a.png "A title")', "Note.md", [["a.png", "margin-file:///a.png"]]],
  ["![alt](<a b.png>)", "Note.md", [["a b.png", "margin-file:///a%20b.png"]]],
  ["![[a.png]]", "Journal/Note.md", [["a.png", "margin-file:///a.png"]]],
  ["![[Photos/a b.jpg]]", "Note.md", [["Photos/a b.jpg", "margin-file:///Photos/a%20b.jpg"]]],
  ["![[a.png|300]]", "Note.md", [["a.png", "margin-file:///a.png"]]],
  ["![alt](../../secrets.png)", "Note.md", [["../../secrets.png", undefined]]],
  ["![alt](/etc/a.png)", "Note.md", [["/etc/a.png", undefined]]],
  ["One ![a](a.png) and ![b](b.png)", "Note.md", [["a.png", "margin-file:///a.png"], ["b.png", "margin-file:///b.png"]]],
  // M41.8: a recording plays in the preview and is no image in the editor.
  ["![Recording](attachments/2026-11-21%2010.31.00.m4a) and ![a](a.png)", "Note.md", [["a.png", "margin-file:///a.png"]]],
] as const) {
  test(`imagesIn reads ${text} in ${noteId}`, () => {
    expect(read(text, noteId)).toEqual(expected);
  });
}

for (const text of [
  "Plain text",
  "[link](a.png)",
  "![[Another note]]",
  "`![alt](a.png)`",
  "```\n![alt](a.png)\n```",
  "![remote](https://example.com/a.png)",
  "![remote](http://example.com/a.png)",
  "![pasted](data:image/png;base64,AAAA)",
] as const) {
  test(`imagesIn shows nothing for ${text}`, () => {
    expect(images(text)).toEqual([]);
  });
}

test("a remote image shows when Settings allows it, at its own URL", () => {
  expect(read("![remote](https://example.com/a.png)", "Note.md", true)).toEqual([["https://example.com/a.png", "https://example.com/a.png"]]);
});

test("each image sits at the end of its line", () => {
  const text = "![a](a.png) trailing words\n\nNext";
  expect(images(text).map(({ at }) => at)).toEqual(["![a](a.png) trailing words".length]);
});

// M12b-P2-2: an embed names a file in the notes folder, so a web address in one is not an image to draw.
test("an embed of a web address is not an image, so its source stays as written, while a file's embed is", () => {
  expect(embedPath("![[https://x.test/a.png]]")).toBeUndefined();
  expect(embedPath("![[attachments/a.png|300]]")).toBe("attachments/a.png");
  expect(images("![[https://x.test/a.png]]\n", "Note.md", true)).toEqual([]);
});
