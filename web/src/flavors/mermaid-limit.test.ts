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
