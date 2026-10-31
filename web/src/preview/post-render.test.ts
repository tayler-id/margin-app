// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { createMarkdown } from "../flavors/profiles";
import { highlightCode, renderMath, renderMermaid } from "./post-render";

function preview(markdown: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = createMarkdown("all").render(markdown);
  return root;
}

function counting<T>(load: () => Promise<T>): { load: () => Promise<T>; count: () => number } {
  let calls = 0;
  return {
    load: () => {
      calls += 1;
      return load();
    },
    count: () => calls,
  };
}

test("math renders through KaTeX, loaded once, with the TeX kept in the MathML annotation", async () => {
  const root = preview("Euler: $e^{i\\pi}+1=0$ and\n\n$$\n\\frac{1}{2}\n$$\n");
  const katex = counting(() => import("katex"));
  await renderMath(root, katex.load);
  expect(katex.count()).toBe(1);
  expect([...root.querySelectorAll("annotation")].map((a) => a.textContent)).toEqual(["e^{i\\pi}+1=0", "\\frac{1}{2}"]);
  expect(root.querySelector(".math-display .katex-display")).not.toBeNull();
});

test("a note without math never loads KaTeX, and dollar amounts stay text", async () => {
  const root = preview("Prices: $5 and $10.\n");
  const katex = counting(() => import("katex"));
  await renderMath(root, katex.load);
  expect(katex.count()).toBe(0);
  expect(root.textContent).toBe("Prices: $5 and $10.\n");
});

test("fenced code with a known language is highlighted by Shiki for light and dark, and other code stays plain", async () => {
  const root = preview("```js\nconst x = 1;\n```\n\n```nosuchlanguage\nplain\n```\n");
  const shiki = counting(() => import("shiki"));
  await highlightCode(root, shiki.load);
  expect(shiki.count()).toBe(1);
  const highlighted = root.querySelector("pre.shiki");
  expect(highlighted?.textContent).toBe("const x = 1;\n");
  expect(highlighted?.querySelector("span[style*='--shiki-dark']")).not.toBeNull();
  expect(root.querySelector("code.language-nosuchlanguage")?.textContent).toBe("plain\n");
});

test("a note without fenced code never loads Shiki", async () => {
  const shiki = counting(() => import("shiki"));
  await highlightCode(preview("Just words.\n"), shiki.load);
  expect(shiki.count()).toBe(0);
});

test("a mermaid block becomes the SVG Mermaid renders for its source, and other notes never load Mermaid", async () => {
  const rendered: string[] = [];
  const fake = { default: { initialize: () => {}, render: async (_id: string, source: string) => (rendered.push(source), { svg: `<svg data-source="${source}"></svg>` }) } };
  const mermaid = counting(async () => fake as unknown as typeof import("mermaid"));
  const root = preview("```mermaid\ngraph TD; A-->B\n```\n");
  await renderMermaid(root, mermaid.load);
  expect(rendered).toEqual(["graph TD; A-->B\n"]);
  expect(root.querySelector(".mermaid-diagram svg")?.getAttribute("data-source")).toBe("graph TD; A-->B\n");
  expect(root.querySelector("pre.mermaid")).toBeNull();
  await renderMermaid(preview("No diagrams.\n"), mermaid.load);
  expect(mermaid.count()).toBe(1);
});
