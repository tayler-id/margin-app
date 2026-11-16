import { markdown } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { expect, test } from "vitest";
import type { FoundConfig } from "./editorconfig";
import { formatCode } from "./format-code";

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
