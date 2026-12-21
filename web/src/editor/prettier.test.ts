import { expect, test } from "vitest";
import { configOptions, editorconfigToPrettier, prettierOptions, prettierParser, runPrettier } from "./prettier";

// M24.521: which blocks Prettier formats, the options it reads as Prettier 3.9.10 reads them, and its output.

test("a block's language names Prettier's parser and the plugins it loads, in any case, and other languages none", () => {
  expect(prettierParser("ts")).toEqual({ parser: "typescript", plugins: ["typescript", "estree"] });
  expect(prettierParser("JavaScript")).toEqual({ parser: "babel", plugins: ["babel", "estree"] });
  expect(prettierParser("json")).toEqual({ parser: "json", plugins: ["babel", "estree"] });
  expect(prettierParser("scss")).toEqual({ parser: "scss", plugins: ["postcss"] });
  expect(prettierParser("yml")).toEqual({ parser: "yaml", plugins: ["yaml"] });
  expect(prettierParser("graphql")).toEqual({ parser: "graphql", plugins: ["graphql"] });
  expect(prettierParser("python")).toBeNull();
  expect(prettierParser("")).toBeNull();
});

test(".editorconfig's pairs become options as Prettier's editorConfigToPrettier makes them", () => {
  expect(editorconfigToPrettier({ indent_style: "tab", tab_width: "8", max_line_length: "100", quote_type: "single", end_of_line: "crlf" })).toEqual({ useTabs: true, tabWidth: 8, printWidth: 100, singleQuote: true, endOfLine: "crlf" });
  expect(editorconfigToPrettier({ indent_style: "space", indent_size: "2", tab_width: "8" })).toEqual({ useTabs: false, tabWidth: 2 });
  expect(editorconfigToPrettier({ indent_size: "tab", max_line_length: "off" })).toEqual({ useTabs: true, printWidth: Number.POSITIVE_INFINITY });
  expect(editorconfigToPrettier({ indent_size: "two", trim_trailing_whitespace: "true" })).toEqual({});
  // With tabs, indent_size is not the tab width. Prettier takes tab_width, and with no style it takes neither.
  expect(editorconfigToPrettier({ indent_style: "tab", indent_size: "2", tab_width: "8" })).toEqual({ useTabs: true, tabWidth: 8 });
  expect(editorconfigToPrettier({ indent_size: "4" })).toEqual({});
});

test("a config is read by its file name, and an override applies when its globs match the block's path", () => {
  const rc = { name: ".prettierrc", text: '{"semi": false, "overrides": [{"files": "*.ts", "options": {"singleQuote": true}}, {"files": ["Work/**"], "excludeFiles": "Work/old/*", "options": {"tabWidth": 4}}]}', folder: "Work" };
  expect(configOptions(rc, "block.ts")).toEqual({ options: { semi: false, singleQuote: true, tabWidth: 4 } });
  expect(configOptions(rc, "block.js")).toEqual({ options: { semi: false, tabWidth: 4 } });
  expect(configOptions({ ...rc, folder: "Work/old" }, "block.js")).toEqual({ options: { semi: false } });
  expect(configOptions({ name: ".prettierrc", text: "semi: false\ntabWidth: 3\n", folder: "" }, "block.js")).toEqual({ options: { semi: false, tabWidth: 3 } });
  expect(configOptions({ name: ".prettierrc.yaml", text: "printWidth: 60\n", folder: "" }, "block.js")).toEqual({ options: { printWidth: 60 } });
  expect(configOptions({ name: "package.json", text: '{"name": "notes", "prettier": {"tabWidth": 4}}', folder: "" }, "block.js")).toEqual({ options: { tabWidth: 4 } });
});

test("a config Margin cannot read says why", () => {
  expect(configOptions({ name: "prettier.config.js", text: "", folder: "" }, "block.js")).toEqual({ problem: "Margin does not run prettier.config.js." });
  expect(configOptions({ name: "package.json", text: '{"prettier": "@acme/prettier-config"}', folder: "" }, "block.js")).toEqual({ problem: "package.json names the shared config @acme/prettier-config, which Margin does not load." });
  expect(configOptions({ name: ".prettierrc", text: "{semi: [", folder: "" }, "block.js")).toEqual({ problem: "Margin could not read .prettierrc." });
  expect(configOptions({ name: ".prettierrc", text: "", folder: "", problem: ".prettierrc is still downloading from iCloud." }, "block.js")).toEqual({ problem: ".prettierrc is still downloading from iCloud." });
});

test("the config wins over .editorconfig, a note keeps its own line endings, and a config's plugins and parser are left out", () => {
  expect(prettierOptions({ indent_style: "tab", end_of_line: "crlf" }, { useTabs: false, semi: false, plugins: ["prettier-plugin-x"], parser: "flow" })).toEqual({ useTabs: false, semi: false, endOfLine: "lf" });
});

test("Prettier formats the code and says why when it cannot", async () => {
  expect(await runPrettier("const a = {b:1}", { parser: "babel", plugins: ["babel", "estree"] }, {})).toEqual({ text: "const a = { b: 1 };" });
  expect(await runPrettier("const a = {b:1}", { parser: "babel", plugins: ["babel", "estree"] }, { semi: false, useTabs: true })).toEqual({ text: "const a = { b: 1 }" });
  expect(await runPrettier("a:\n  - 1\n  -   2", { parser: "yaml", plugins: ["yaml"] }, {})).toEqual({ text: "a:\n  - 1\n  - 2" });
  expect(await runPrettier("const = ;", { parser: "babel", plugins: ["babel", "estree"] }, {})).toEqual({ problem: "Unexpected token (1:7)" });
});
