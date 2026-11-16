import { expect, test } from "vitest";
import { codeConventions, fileNameFor, formatBody, globMatches, parseEditorConfig, reindent } from "./editorconfig";

// M24.52: a code block's conventions from the project's .editorconfig files, and the block written to them.

test("a glob's star stops at a slash and two stars do not, and a glob with no slash matches at any depth", () => {
  expect(globMatches("*.py", "block.py")).toBe(true);
  expect(globMatches("*.py", "docs/Trip/block.py")).toBe(true);
  expect(globMatches("*.py", "block.pyc")).toBe(false);
  expect(globMatches("docs/*.py", "docs/block.py")).toBe(true);
  expect(globMatches("docs/*.py", "docs/Trip/block.py")).toBe(false);
  expect(globMatches("docs/**.py", "docs/Trip/block.py")).toBe(true);
  expect(globMatches("/docs/*.py", "docs/block.py")).toBe(true);
  expect(globMatches("lib/*.py", "docs/lib/block.py")).toBe(false);
  expect(globMatches("*", "docs/block")).toBe(true);
});

test("a glob's question mark, sets, braces, number ranges and escapes", () => {
  expect(globMatches("block.?s", "block.js")).toBe(true);
  expect(globMatches("block.?s", "block.mjs")).toBe(false);
  expect(globMatches("*.[ch]", "block.h")).toBe(true);
  expect(globMatches("*.[!ch]", "block.h")).toBe(false);
  expect(globMatches("*.[!ch]", "block.m")).toBe(true);
  expect(globMatches("*.{js,ts}", "block.ts")).toBe(true);
  expect(globMatches("*.{js,{c,m}ts}", "block.mts")).toBe(true);
  expect(globMatches("*.{js,ts}", "block.rs")).toBe(false);
  expect(globMatches("v{1..12}.txt", "v7.txt")).toBe(true);
  expect(globMatches("v{1..12}.txt", "v13.txt")).toBe(false);
  expect(globMatches("v{-3..3}.txt", "v-2.txt")).toBe(true);
  expect(globMatches("{single}.txt", "{single}.txt")).toBe(true);
  expect(globMatches("\\*.py", "*.py")).toBe(true);
  expect(globMatches("\\*.py", "a.py")).toBe(false);
});

test("a file's root, its sections in order, and keys and known values of any case, with comments left out", () => {
  expect(parseEditorConfig("; top\nroot = TRUE\n\n[*]\nIndent_Style = Space\n# a comment\n[*.{md,txt}]\ntrim_trailing_whitespace=false\nmy_key = KeepMe\n")).toEqual({
    root: true,
    sections: [
      { glob: "*", pairs: { indent_style: "space" } },
      { glob: "*.{md,txt}", pairs: { trim_trailing_whitespace: "false", my_key: "KeepMe" } },
    ],
  });
  expect(parseEditorConfig("[*]\nroot = true\n").root).toBe(false);
});

test("the nearest file's pairs win, a later section beats an earlier one, unset takes a pair away, and a root file ends the search", () => {
  const files = [
    { text: "[*.py]\nindent_size = 2\n[*]\ntrim_trailing_whitespace = true\n", folder: "Trip" },
    { text: "root = true\n[*]\nindent_style = space\nindent_size = 4\n[*.py]\nindent_size = 8\n", folder: "Notes/Trip" },
    { text: "[*]\nindent_style = tab\ntab_width = 8\n", folder: "repo/Notes/Trip" },
  ];
  expect(codeConventions(files, "block.py")).toEqual({ style: "space", size: 2, tabWidth: 2, trim: true });
  expect(codeConventions(files, "block.js")).toEqual({ style: "space", size: 4, tabWidth: 4, trim: true });
  expect(codeConventions([{ text: "[*]\nindent_style = tab\nindent_size = 4\n[*.go]\nindent_size = unset\n", folder: "" }], "block.go")).toEqual({ style: "tab" });
  expect(codeConventions([{ text: "[*]\nindent_size = tab\ntab_width = 3\nindent_style = tab\n", folder: "" }], "block")).toEqual({ style: "tab", size: 3, tabWidth: 3 });
  expect(codeConventions([{ text: "[*]\nindent_style = sideways\nindent_size = many\ntrim_trailing_whitespace = false\n", folder: "" }], "block")).toEqual({ trim: false });
  expect(codeConventions([{ text: "[*.md]\nindent_style = space\n", folder: "" }], "block.py")).toEqual({});
  expect(codeConventions([{ text: "[lib/*.py]\nindent_size = 2\n", folder: "lib" }], "block.py")).toEqual({ size: 2, tabWidth: 2 });
});

test("a block's language names the file its sections match, and no language names a file with no extension", () => {
  expect(["python", "py", "JavaScript", "ts", "shell", "makefile", "elixir", ""].map(fileNameFor)).toEqual(["block.py", "block.py", "block.js", "block.ts", "block.sh", "Makefile", "block.elixir", "block"]);
});

const spaces2 = { style: "space", size: 2, tabWidth: 2 } as const;
const spaces4 = { style: "space", size: 4, tabWidth: 4 } as const;

test("tabs become the project's spaces, a step at a time", () => {
  expect(reindent(["def f():", "\tif x:", "\t\treturn 1", "", "\treturn 0"], spaces2)).toEqual(["def f():", "  if x:", "    return 1", "", "  return 0"]);
});

test("a step of four spaces becomes two, and one of two becomes four", () => {
  expect(reindent(["a {", "    b: 1;", "        c: 2;", "}"], spaces2)).toEqual(["a {", "  b: 1;", "    c: 2;", "}"]);
  expect(reindent(["a {", "  b: 1;", "    c: 2;", "}"], spaces4)).toEqual(["a {", "    b: 1;", "        c: 2;", "}"]);
});

test("spaces become tabs, one a step", () => {
  expect(reindent(["func f() {", "    if x {", "        return", "    }", "}"], { style: "tab", size: 4, tabWidth: 4 })).toEqual(["func f() {", "\tif x {", "\t\treturn", "\t}", "}"]);
});

test("an indent that is no whole number of the block's step keeps its width", () => {
  expect(reindent(["call(a,", "     b)", "    done"], spaces2)).toEqual(["call(a,", "     b)", "    done"]);
  expect(reindent(["call(a,", "      b)", "    done"], { style: "tab", size: 4, tabWidth: 4 })).toEqual(["call(a,", "\t  b)", "\tdone"]);
  expect(reindent(["a", "    b", "\t  c"], { style: "space", size: 2, tabWidth: 4 })).toEqual(["a", "    b", "      c"]);
});

test("trailing spaces go when the project says so, a line of only spaces becomes empty, and no style leaves indents as written", () => {
  expect(reindent(["a = 1  ", "  ", "b = 2\t"], { trim: true })).toEqual(["a = 1", "", "b = 2"]);
  expect(reindent(["a = 1  "], { trim: false })).toEqual(["a = 1  "]);
  expect(reindent(["a", "\tb", "    c"], { size: 2, tabWidth: 2 })).toEqual(["a", "\tb", "    c"]);
});

test("a block in a list item keeps the item's indent, one in a quote keeps its marks, and a line without them leaves the block alone", () => {
  expect(formatBody("- ```py", ["  def f():", "  \treturn 1"], spaces4)).toEqual(["  def f():", "      return 1"]);
  expect(formatBody("   ```py", ["   def f():", "   \treturn 1"], spaces4)).toEqual(["   def f():", "       return 1"]);
  expect(formatBody("> ```js", ["> if (a) {", ">     b();", "> }"], spaces2)).toEqual(["> if (a) {", ">   b();", "> }"]);
  expect(formatBody("> - ```js", [">   if (a) {", ">       b();", ">   }"], spaces2)).toEqual([">   if (a) {", ">     b();", ">   }"]);
  expect(formatBody("> ```js", ["> if (a) {", "    b();"], spaces2)).toBeNull();
});
