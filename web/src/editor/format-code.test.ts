import { markdown } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import type { FoundConfig } from "./editorconfig";
import { formatBlocks, formatCode } from "./format-code";
import type { FoundPrettierConfig } from "./prettier";

// M24.52: Format Code Blocks writes the block at the caret, or every block, in the project's conventions.

const configs: FoundConfig[] = [{ text: "root = true\n[*]\nindent_style = space\nindent_size = 2\ntrim_trailing_whitespace = true\n[*.go]\nindent_style = tab\n", folder: "" }];

function run(doc: string, pos: number, files: readonly FoundConfig[] = configs): { text: string; said: string } {
  const state = EditorState.create({ doc, extensions: markdown() });
  const { spec, said } = formatCode(state, pos, files);
  return { text: spec === null ? doc : state.update(spec).state.doc.toString(), said };
}

const note = "# Code\n\n```py\ndef f():\n\treturn 1  \n```\n\nSome words.\n\n```go\nfunc f() {\n    return\n}\n```\n";

test("the block at the caret alone is written in its language's conventions", () => {
  expect(run(note, note.indexOf("return 1"))).toEqual({
    text: "# Code\n\n```py\ndef f():\n  return 1\n```\n\nSome words.\n\n```go\nfunc f() {\n    return\n}\n```\n",
    said: "Formatted the code block by .editorconfig.",
  });
});

test("with the caret outside every block, each block is written in its own conventions", () => {
  expect(run(note, note.indexOf("Some"))).toEqual({
    text: "# Code\n\n```py\ndef f():\n  return 1\n```\n\nSome words.\n\n```go\nfunc f() {\n\treturn\n}\n```\n",
    said: "Formatted 2 code blocks by .editorconfig.",
  });
});

test("code that already follows the conventions, no .editorconfig, a language no section names, and a note with no blocks each say so", () => {
  const done = "```py\ndef f():\n  return 1\n```\n";
  expect(run(done, 0)).toEqual({ text: done, said: "The code already follows .editorconfig." });
  expect(run(note, 0, [])).toEqual({ text: note, said: "No .editorconfig applies to this note." });
  expect(run(done, 0, [{ text: "[*.md]\nindent_style = space\n", folder: "" }])).toEqual({ text: done, said: "No .editorconfig names an indent or trailing spaces for py." });
  expect(run(note, note.indexOf("Some"), [{ text: "[*.md]\nindent_style = space\n", folder: "" }])).toEqual({ text: note, said: "No .editorconfig names an indent or trailing spaces for these code blocks." });
  expect(run("Just words.\n", 0)).toEqual({ text: "Just words.\n", said: "This note has no code blocks." });
});

test("an unclosed block runs to the note's end, a block in a quote keeps its marks, and a block with no language takes the * section", () => {
  expect(run("```py\nif x:\n\tgo()", 8).text).toBe("```py\nif x:\n  go()");
  expect(run("> ```js\n> if (a) {\n>     b();\n> }\n> ```\n", 12).text).toBe("> ```js\n> if (a) {\n>   b();\n> }\n> ```\n");
  expect(run("```\nlist:\n    - item\n```\n", 6).text).toBe("```\nlist:\n  - item\n```\n");
});

// M24.521: a block in a language Prettier formats goes through Prettier, the rest as M24.52 writes them.

async function prettier(doc: string, pos: number, files: readonly FoundConfig[] = [], found: FoundPrettierConfig | null = null): Promise<{ text: string; said: string }> {
  const state = EditorState.create({ doc, extensions: markdown() });
  const { spec, said } = await formatBlocks(state, pos, files, found);
  return { text: spec === null ? doc : state.update(spec).state.doc.toString(), said };
}

test("a block Prettier formats is written by Prettier's defaults with no config at all", async () => {
  expect(await prettier("```ts\nconst a = {b:1}\n```\n", 6)).toEqual({ text: "```ts\nconst a = { b: 1 };\n```\n", said: "Formatted the code block with Prettier." });
});

test("a block in a list keeps its item's indent, and one in a quote its marks, blank lines too", async () => {
  expect(await prettier("- ```js\n  if (a) {b()}\n  ```\n", 10)).toEqual({ text: "- ```js\n  if (a) {\n    b();\n  }\n  ```\n", said: "Formatted the code block with Prettier." });
  expect(await prettier("> ```js\n> a()\n>\n>\n> b()\n> ```\n", 10)).toEqual({ text: "> ```js\n> a();\n>\n> b();\n> ```\n", said: "Formatted the code block with Prettier." });
});

test("the Prettier config wins over .editorconfig, whose pairs Prettier reads too", async () => {
  const tabs: FoundConfig[] = [{ text: "[*]\nindent_style = tab\n", folder: "" }];
  const found = { name: ".prettierrc", text: '{"semi": false}', folder: "" };
  expect(await prettier("```js\nif (a) {b()}\n```\n", 10, tabs, found)).toEqual({ text: "```js\nif (a) {\n\tb()\n}\n```\n", said: "Formatted the code block with Prettier." });
});

test("code Prettier cannot read stays as written and the notice says why", async () => {
  expect(await prettier("```js\nconst = ;\n```\n", 8)).toEqual({ text: "```js\nconst = ;\n```\n", said: "Prettier could not read the js block: Unexpected token (1:7)" });
});

test("with the caret outside every block, a Prettier block and an .editorconfig block are written together and counted apart", async () => {
  const doc = "```py\ndef f():\n\treturn 1  \n```\n\nWords.\n\n```js\nf( 1 )\n```\n";
  expect(await prettier(doc, doc.indexOf("Words"), configs)).toEqual({ text: "```py\ndef f():\n  return 1\n```\n\nWords.\n\n```js\nf(1);\n```\n", said: "Formatted 2 code blocks, 1 with Prettier and 1 by .editorconfig." });
});

test("a config Margin does not run leaves Prettier out and the block to .editorconfig, and says so", async () => {
  const found = { name: "prettier.config.js", text: "", folder: "" };
  expect(await prettier("```js\nif (a) {\n\tb()  \n}\n```\n", 10, configs, found)).toEqual({ text: "```js\nif (a) {\n  b()\n}\n```\n", said: "Margin does not run prettier.config.js. Formatted the code block by .editorconfig." });
});

test("a Prettier block already written as Prettier writes it says so", async () => {
  expect(await prettier("```js\nf(1);\n```\n", 8)).toEqual({ text: "```js\nf(1);\n```\n", said: "The code already follows Prettier." });
});
