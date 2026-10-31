import { expect, test } from "vitest";
import { createMarkdown } from "./profiles";

/** Milliseconds to render `text` in the All profile, the slowest, best of two runs. */
function renderTime(text: string): number {
  const md = createMarkdown("all");
  let best = Number.POSITIVE_INFINITY;
  for (let run = 0; run < 2; run += 1) {
    const start = performance.now();
    md.render(text);
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

// Each opener below never closes. A rule that searched the rest of the note once per opener
// took about a second at these sizes; one search per note takes tens of milliseconds.
const budget = 250;

test("12,000 unclosed $$ lines render within the budget", () => {
  expect(renderTime("$$ a\n".repeat(12_000))).toBeLessThan(budget);
});

test("12,000 unclosed CriticMarkup, wikilink, comment and inline math openers each render within the budget", () => {
  for (const opener of ["{++ a ", "[[a ", "%%a ", "a $$b ", "\\\\(a "]) {
    expect(renderTime(opener.repeat(12_000)), opener).toBeLessThan(budget);
  }
});

test("thousands of table of contents markers cannot make render throw, because only the first expands", () => {
  const text = "[TOC]\n\n".repeat(4_000) + "# Heading\n\n".repeat(4_000);
  const html = createMarkdown("all").render(text);
  expect(html.split('<nav class="toc">').length - 1).toBe(1);
  expect(html.startsWith('<nav class="toc">')).toBe(true);
});

test("a miss inside a CriticMarkup span does not hide a closer after it", () => {
  expect(createMarkdown("all").render("{++a [[b ++} then [[c]]\n")).toBe(
    '<p><ins>a [[b </ins> then <a class="wikilink" href="#" data-target="c">c</a></p>\n',
  );
});
