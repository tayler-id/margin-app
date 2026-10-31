import { expect, test } from "vitest";
import gfm from "../../spec/cmark-gfm-extensions-0.29.0.gfm.13.txt?raw";
import commonmark from "../../spec/commonmark-0.31.2.txt?raw";
import { createMarkdown } from "./profiles";
import { parseSpecExamples } from "./spec-examples";
import { countsLine, runSpec } from "./spec-runner";

test("the CommonMark profile passes every CommonMark 0.31.2 example", () => {
  const md = createMarkdown("commonmark");
  const result = runSpec(parseSpecExamples(commonmark), (markdown) => md.render(markdown));
  console.log(countsLine("CommonMark 0.31.2 examples, CommonMark profile", result));
  expect(result.failures.map((f) => `${f.example.number} ${f.example.section}`)).toEqual([]);
  expect(result.passed).toBe(652);
});

const gfmChapters = ["Tables", "Strikethroughs", "Autolinks", "HTML tag filter", "Task lists"];

test("the GitHub profile passes the cmark-gfm examples for tables, strikethrough, autolinks, the tag filter and task lists", () => {
  const md = createMarkdown("github");
  const examples = parseSpecExamples(gfm);
  const result = runSpec(
    examples.filter((e) => gfmChapters.includes(e.chapter)),
    (markdown) => md.render(markdown),
  );
  console.log(countsLine(`cmark-gfm extension examples (${gfmChapters.join(", ")}), GitHub profile`, result));
  expect(result.failures.map((f) => `${f.example.number} ${f.example.chapter}`)).toEqual([]);
  expect(result.passed).toBe(25);
});
