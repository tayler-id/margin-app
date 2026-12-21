import { expect, test } from "vitest";
import { createMarkdown } from "./profiles";

// M24.391: past 50,000 characters Mermaid draws a tinted box of its own, which Margin's rules leave out.

test("a mermaid block past Mermaid's limit shows as code with one line that says why, and a short one is a diagram", () => {
  const md = createMarkdown("all");
  const long = `graph TD\n${"  a --> b\n".repeat(6000)}`;
  const html = md.render("```mermaid\n" + long + "```\n");
  expect(html.includes('<pre class="mermaid">')).toBe(false);
  expect(html.endsWith('<p class="schema-diagram-note">This diagram is past the 50,000 characters Mermaid draws.</p>\n')).toBe(true);
  expect(md.render("```mermaid\ngraph TD\n  a --> b\n```\n")).toBe('<pre class="mermaid">graph TD\n  a --&gt; b\n</pre>\n');
});

// M22's review: 400 tables took 3.7 s to draw on the page's own thread. On 2026-11-14 headless WebKit drew
// 100 tables in 1.0 s, 150 in 1.5 s, 200 in 1.8 s and 400 in 4.6 s, so past 150 a schema gets the quiet line.
test("a schema past 150 tables gets the quiet line in place of a diagram, and one of 150 is drawn", () => {
  const md = createMarkdown("all");
  const schema = (count: number) => "```sql\n" + Array.from({ length: count }, (_, at) => `CREATE TABLE t${at} (id int PRIMARY KEY);`).join("\n") + "\n```\n";
  expect(md.render(schema(151))).toContain('<p class="schema-diagram-note">This schema is too large to draw as a diagram.</p>');
  expect(md.render(schema(151))).not.toContain("schema-diagram\">erDiagram");
  expect(md.render(schema(150))).toContain('<pre class="mermaid schema-diagram">erDiagram');
});
