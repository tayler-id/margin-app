import { expect, test } from "vitest";
import { type Condition, conditionOf, keeps, labelOf, textFor } from "./conditional";
import { createMarkdown } from "./profiles";

// M24.48: Quarto's conditional sections, kept or dropped per export format.

test("an opening line names its rule, and anything else is no conditional section", () => {
  expect(conditionOf('::: {.content-visible when-format="pdf"}')).toEqual({ show: true, when: "pdf", unless: null });
  expect(conditionOf('::: {.content-hidden unless-format="html"}')).toEqual({ show: false, when: null, unless: "html" });
  expect(conditionOf('::::: {.content-visible when-format="html" unless-format="pdf"}')).toEqual({ show: true, when: "html", unless: "pdf" });
  expect(conditionOf(":::note")).toBeNull();
  expect(conditionOf("::: {.callout}")).toBeNull();
  expect(conditionOf('::: {.content-visible when-meta="draft"}')).toBeNull();
});

const rule = (show: boolean, when: string | null, unless: string | null = null): Condition => ({ show, when, unless });

test("each format keeps what its rule allows, with Quarto's latex for pdf", () => {
  const cases: [Condition, boolean, boolean][] = [
    [rule(true, "pdf"), false, true],
    [rule(true, "latex"), false, true],
    [rule(true, "html"), true, false],
    [rule(false, "html"), false, true],
    [rule(true, null, "pdf"), true, false],
    [rule(false, null, "html"), true, false],
    [rule(true, "docx"), false, false],
    [rule(false, "docx"), true, true],
  ];
  for (const [condition, html, pdf] of cases) {
    expect([keeps(condition, "html"), keeps(condition, "pdf")], JSON.stringify(condition)).toEqual([html, pdf]);
  }
});

test("the preview's label says which exports keep the section", () => {
  expect(labelOf(rule(true, "pdf"))).toBe("Only in PDF");
  expect(labelOf(rule(false, "pdf"))).toBe("Only in HTML");
  expect(labelOf(rule(true, "docx"))).toBe("In no export");
  expect(labelOf(rule(false, "docx"))).toBe("In every export");
});

test("the Pandoc and All profiles render a section as a div that carries its rule, and GitHub leaves it as text", () => {
  const source = '::: {.content-visible when-format="pdf"}\nPaper only.\n:::\n\nAfter.\n';
  const div = '<div class="conditional" data-show="visible" data-when="pdf" data-label="Only in PDF">\n<p>Paper only.</p>\n</div>\n<p>After.</p>\n';
  expect(createMarkdown("all").render(source)).toBe(div);
  expect(createMarkdown("pandoc").render(source)).toBe(div);
  expect(createMarkdown("github").render(source)).toBe('<p>::: {.content-visible when-format=&quot;pdf&quot;}\nPaper only.\n:::</p>\n<p>After.</p>\n');
});

test("sections nest, and an unclosed one runs to the end of the note", () => {
  expect(createMarkdown("all").render('::: {.content-hidden when-format="html"}\nOut.\n\n:::: {.content-visible when-format="pdf"}\nIn.\n::::\n:::\n')).toBe(
    '<div class="conditional" data-show="hidden" data-when="html" data-label="Only in PDF">\n<p>Out.</p>\n<div class="conditional" data-show="visible" data-when="pdf" data-label="Only in PDF">\n<p>In.</p>\n</div>\n</div>\n',
  );
  expect(createMarkdown("all").render('::: {.content-visible when-format="pdf"}\nTo the end.\n')).toBe('<div class="conditional" data-show="visible" data-when="pdf" data-label="Only in PDF">\n<p>To the end.</p>\n</div>\n');
});

test("the text for a format keeps its sections without their fence lines, drops the rest with the blank line after, and leaves code alone", () => {
  const source = ["# Plan", "", '::: {.content-visible when-format="pdf"}', "Paper only.", ":::", "", '::: {.content-visible when-format="html"}', "Screen only.", ":::", "", "```", ":::", "```", ""].join("\n");
  expect(textFor(source, "html")).toBe(["# Plan", "", "Screen only.", "", "```", ":::", "```", ""].join("\n"));
  expect(textFor(source, "pdf")).toBe(["# Plan", "", "Paper only.", "", "```", ":::", "```", ""].join("\n"));
});

test("code inside a section keeps its own colons, and an opening line inside code stays code", () => {
  expect(createMarkdown("all").render('::: {.content-visible when-format="pdf"}\n```\n:::\n```\nAfter code.\n:::\n')).toBe(
    '<div class="conditional" data-show="visible" data-when="pdf" data-label="Only in PDF">\n<pre><code>:::\n</code></pre>\n<p>After code.</p>\n</div>\n',
  );
  const quoted = ["```", '::: {.content-visible when-format="pdf"}', "```", "Last.", ""].join("\n");
  expect(textFor(quoted, "html")).toBe(quoted);
});

test("an admonition's :::note nests inside a section, its own closing line closing it", () => {
  const html = createMarkdown("all").render('::: {.content-visible when-format="pdf"}\n:::note\nMind the tide.\n:::\nStill paper.\n:::\n\nAfter.\n');
  expect(html.startsWith('<div class="conditional" data-show="visible" data-when="pdf" data-label="Only in PDF">\n')).toBe(true);
  expect(html.endsWith("<p>Still paper.</p>\n</div>\n<p>After.</p>\n")).toBe(true);
  expect(html).toContain("Mind the tide.");
});
