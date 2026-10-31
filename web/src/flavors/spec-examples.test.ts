import { expect, test } from "vitest";
import commonmark from "../../spec/commonmark-0.31.2.txt?raw";
import gfm from "../../spec/cmark-gfm-extensions-0.29.0.gfm.13.txt?raw";
import { parseSpecExamples } from "./spec-examples";

const fence = "`".repeat(32);

test("an example holds the Markdown before the dot line and the HTML after it, with arrows as tabs", () => {
  const text = ["# Tabs", "", "Prose.", "", `${fence} example`, "→foo", ".", "<pre><code>foo", "</code></pre>", fence, "", "## Empty", `${fence} example table`, ".", fence, ""].join("\n");
  expect(parseSpecExamples(text)).toEqual([
    { number: 1, section: "Tabs", chapter: "Tabs", markdown: "\tfoo\n", html: "<pre><code>foo\n</code></pre>\n" },
    { number: 2, section: "Empty", chapter: "Empty", markdown: "", html: "" },
  ]);
});

test("a heading inside an example is Markdown, not a new section", () => {
  const text = ["## ATX headings", `${fence} example`, "# foo", ".", "<h1>foo</h1>", fence, `${fence} example`, "bar", ".", "<p>bar</p>", fence].join("\n");
  expect(parseSpecExamples(text).map((e) => `${e.number} ${e.section} ${JSON.stringify(e.markdown)}`)).toEqual(['1 ATX headings "# foo\\n"', '2 ATX headings "bar\\n"']);
});

test("the vendored files hold 652 CommonMark examples and 30 cmark-gfm extension examples", () => {
  const examples = parseSpecExamples(commonmark);
  expect(examples.length).toBe(652);
  expect(examples[0]).toEqual({ number: 1, section: "Tabs", chapter: "Tabs", markdown: "\tfoo\tbaz\t\tbim\n", html: "<pre><code>foo\tbaz\t\tbim\n</code></pre>\n" });
  expect(examples.at(-1)?.number).toBe(652);
  const extensions = parseSpecExamples(gfm);
  expect(extensions.length).toBe(30);
  expect(extensions.filter((e) => e.section === "Strikethroughs").map((e) => e.number)).toEqual([17, 18]);
  expect(extensions.filter((e) => e.chapter === "Tables").length).toBe(16);
  expect(extensions[15]?.section).toBe("a table can be recognised when separated from a paragraph of text without an empty line");
});
