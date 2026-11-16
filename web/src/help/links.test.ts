import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { headingsOf, parsePage } from "./pages";

// The guide's links between pages: every other.md and other.md#part leads to a page and a part that
// exist, by the same anchor rule the Help viewer gives its headings, and every page ends with See also.

const folder = join(__dirname, "../../../help/pages");
const pages = readdirSync(folder)
  .filter((name) => name.endsWith(".md"))
  .map((name) => parsePage(name.replace(/\.md$/, ""), readFileSync(join(folder, name), "utf8")));

const outsideCode = (body: string): string => body.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, "").replace(/`[^`\n]*`/g, "");

test("every link between guide pages leads to a page and a part that exist", () => {
  const ids = new Map(pages.map((page) => [page.slug, new Set(headingsOf(page.body).map((heading) => heading.id))]));
  const broken: string[] = [];
  let checked = 0;
  for (const page of pages) {
    for (const [, target, part] of outsideCode(page.body).matchAll(/\]\((?:([\w-]+)\.md)?(?:#([\w-]+))?\)/g)) {
      if (target === undefined && part === undefined) continue;
      const slug = target ?? page.slug;
      checked += 1;
      const parts = ids.get(slug);
      if (!parts) broken.push(`${page.slug} -> ${slug}`);
      else if (part && !parts.has(part)) broken.push(`${page.slug} -> ${slug}#${part}`);
    }
  }
  expect({ broken, enough: checked > 300 }).toEqual({ broken: [], enough: true });
});

test("every guide page ends with See also", () => {
  const without = pages.filter((page) => headingsOf(page.body).at(-1)?.text !== "See also").map((page) => page.slug);
  expect(without).toEqual([]);
});
