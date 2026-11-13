import { EditorSelection, EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import { imageAt, imageChanges } from "./image-text";
import { editorLanguage } from "./syntax";

/** A note with the caret at `§`. */
function note(marked: string): EditorState {
  const at = marked.indexOf("§");
  if (at < 0) throw new Error(`no caret in ${JSON.stringify(marked)}`);
  return EditorState.create({ doc: marked.replace("§", ""), selection: EditorSelection.cursor(at), extensions: [editorLanguage("all")] });
}

const read = (marked: string) => imageAt(note(marked));

/** The note after the image at the caret is given `alt` and `caption`. */
function written(marked: string, alt: string, caption: string): string {
  const state = note(marked);
  const image = imageAt(state);
  if (!image) throw new Error(`no image at the caret in ${JSON.stringify(marked)}`);
  return state.update({ changes: imageChanges(state, image, alt, caption) }).state.doc.toString();
}

test("the image the caret is in gives its alt text and its title as the caption", () => {
  expect(read('See ![A §dot](img/a.png "The dot, 2026") here')).toEqual({ from: 4, to: 39, alt: "A dot", caption: "The dot, 2026" });
  expect(read("![A dot](img/a.png)§")).toEqual({ from: 0, to: 19, alt: "A dot", caption: "" });
  expect(read("§![](a.png)")).toEqual({ from: 0, to: 10, alt: "", caption: "" });
});

test("a title in any of its three forms is read, and what is escaped is read as it means", () => {
  expect(read("![a§](a.png 'single')")?.caption).toBe("single");
  expect(read("![a§](a.png (in parens))")?.caption).toBe("in parens");
  expect(read('![a \\] b§](x.png "say \\"hi\\" \\\\ there")')).toEqual({ from: 0, to: 38, alt: "a ] b", caption: 'say "hi" \\ there' });
  expect(read('![a§](<my pic.png> "c")')).toEqual({ from: 0, to: 22, alt: "a", caption: "c" });
});

test("on a line with one image the caret may be anywhere, and with two it must be in one", () => {
  expect(read("§Before ![one](a.png) after")?.alt).toBe("one");
  expect(read("Before ![one](a.png) after§")?.alt).toBe("one");
  expect(read("§![one](a.png) and ![two](b.png)")?.alt).toBe("one");
  expect(read("![one](a.png) §and ![two](b.png)")).toBeNull();
  expect(read("![one](a.png) and ![tw§o](b.png)")?.alt).toBe("two");
  expect(read("![one](a.png)\n§\n![two](b.png)")).toBeNull();
});

test("what is no image with a path has neither", () => {
  expect(read("![a§][ref]\n\n[ref]: x.png")).toBeNull();
  expect(read("![[x.png§]]")).toBeNull();
  expect(read("[a§](b.png)")).toBeNull();
  expect(read("![a§]()")).toBeNull();
  expect(read("```\n![a§](b.png)\n```")).toBeNull();
  expect(read("plain §words")).toBeNull();
});

test("writing sets the alt text and the title, escaped, and leaves the path as it was written", () => {
  expect(written("![old§](a.png)", "New [alt]", 'He said "go"')).toBe('![New \\[alt\\]](a.png "He said \\"go\\"")');
  expect(written("![a§](a.png 'old')", "a", "new")).toBe('![a](a.png "new")');
  expect(written("![a§](a.png (old))", "b", "")).toBe("![b](a.png)");
  expect(written('![a§](<my pic.png> "old")', "a", "c")).toBe('![a](<my pic.png> "c")');
  expect(written("![a§](<my pic.png>)", "a", "c")).toBe('![a](<my pic.png> "c")');
  expect(written("Before ![a§](a.png) after", "", "Two\nlines \\ slash")).toBe('Before ![](a.png "Two lines \\\\ slash") after');
});

test("what is written reads back as it was typed", () => {
  for (const [alt, caption] of [
    ["A [bracketed] \\ alt", 'A "quoted" \\ caption'],
    ["", "(parens) and 'single'"],
    ["plain", ""],
  ] as const) {
    const text = written("![x§](a.png)", alt, caption);
    expect(imageAt(note(`§${text}`)), text).toEqual({ from: 0, to: text.length, alt, caption });
  }
});

test("an image whose text is as asked is changed nowhere", () => {
  const state = note('![a§](a.png "c")');
  const image = imageAt(state);
  expect(image && imageChanges(state, image, "a", "c")).toEqual([]);
});

test("a note that changed under the sheet, so the image is no longer where it was, is not written to", () => {
  const before = note("![a§](a.png)");
  const image = imageAt(before);
  if (!image) throw new Error("no image");
  expect(imageChanges(note("Moved ![a§](a.png)"), image, "new", "caption")).toEqual([]);
  expect(imageChanges(note("No image here§"), image, "new", "caption")).toEqual([]);
  // The same image in the same place is written to.
  expect(imageChanges(note("![a§](a.png)"), image, "new", "").length).toBe(1);
});
