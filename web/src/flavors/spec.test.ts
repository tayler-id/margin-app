import { expect, test } from "vitest";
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
