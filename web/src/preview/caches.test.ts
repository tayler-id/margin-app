// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { createMarkdown } from "../flavors/profiles";
import { fillFromCache, highlightCode, renderMath, renderMermaid, trimCache } from "./post-render";

function preview(markdown: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = createMarkdown("all").render(markdown);
  return root;
}

const refuse = async (): Promise<never> => {
  throw new Error("loaded again");
};

test("math, code and a diagram rendered once fill a later render from the cache, without loading anything", async () => {
  const note = "Euler $e^{i\\pi}=-1$.\n\n```js\nconst cached = 1;\n```\n\n```mermaid\ngraph TD; Q-->R\n```\n";
  const fake = { default: { initialize: () => {}, render: async (_id: string, source: string) => ({ svg: `<svg data-source="${source}"></svg>` }) } };
  const first = preview(note);
  await renderMath(first);
  await highlightCode(first);
  await renderMermaid(first, async () => fake as unknown as typeof import("mermaid"));

  const second = preview(note);
  fillFromCache(second);
  await renderMath(second, refuse);
  await highlightCode(second, refuse);
  await renderMermaid(second, refuse);
  expect(second.querySelector(".math-inline annotation")?.textContent).toBe("e^{i\\pi}=-1");
  expect(second.querySelector("pre.shiki")?.textContent).toBe("const cached = 1;\n");
  expect(second.querySelector(".mermaid-diagram svg")?.getAttribute("data-source")).toBe("graph TD; Q-->R\n");
});

test("a changed source is not served from the cache", async () => {
  const first = preview("$a+b$\n");
  await renderMath(first);
  const second = preview("$a+c$\n");
  fillFromCache(second);
  expect(second.querySelector(".katex")).toBeNull();
  expect(second.querySelector(".math-inline")?.textContent).toBe("a+c");
});

test("a pass that resumes after a newer render changed the source leaves that element alone", async () => {
  const root = preview("$a+b$\n\n```js\nlet stale = 1;\n```\n\n```mermaid\ngraph TD; S-->T\n```\n");
  let release = (): void => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const fake = { default: { initialize: () => {}, render: async (_id: string, source: string) => ({ svg: `<svg data-source="${source}"></svg>` }) } };
  const passes = Promise.all([
    renderMath(root, async () => (await gate, import("katex"))),
    highlightCode(root, async () => (await gate, import("shiki"))),
    renderMermaid(root, async () => (await gate, fake as unknown as typeof import("mermaid"))),
  ]);
  const math = root.querySelector(".math-inline");
  const code = root.querySelector("pre > code");
  const diagram = root.querySelector("pre.mermaid");
  if (!math || !code || !diagram) throw new Error("the note rendered no math, code or diagram");
  math.textContent = "a+c";
  code.textContent = "let fresh = 2;\n";
  diagram.textContent = "graph TD; U-->V\n";
  release();
  await passes;
  expect(root.querySelector(".math-inline")?.innerHTML).toBe("a+c");
  expect(root.querySelector("pre > code")?.textContent).toBe("let fresh = 2;\n");
  expect(root.querySelector("pre.mermaid")?.textContent).toBe("graph TD; U-->V\n");
  expect([root.querySelector(".katex"), root.querySelector("pre.shiki"), root.querySelector(".mermaid-diagram")]).toEqual([null, null, null]);
});

test("passes that overlap, as they do while a library is still loading, render each source once", async () => {
  const renders = { math: 0, code: 0, diagram: 0 };
  const katex = await import("katex");
  const shiki = await import("shiki");
  const countingKatex = { default: { renderToString: (...args: Parameters<typeof katex.default.renderToString>) => (renders.math++, katex.default.renderToString(...args)) } };
  const countingShiki = {
    ...shiki,
    createHighlighter: async (options: Parameters<typeof shiki.createHighlighter>[0]) => {
      const highlighter = await shiki.createHighlighter(options);
      const codeToHtml = highlighter.codeToHtml.bind(highlighter);
      highlighter.codeToHtml = (...args) => (renders.code++, codeToHtml(...args));
      return highlighter;
    },
  };
  const countingMermaid = { default: { initialize: () => {}, render: async (_id: string, source: string) => (renders.diagram++, { svg: `<svg data-source="${source}"></svg>` }) } };
  let release = (): void => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const note = "$o+v$\n\n```js\nlet overlap = 1;\n```\n\n```mermaid\ngraph TD; O-->V\n```\n";
  const run = (root: HTMLElement) => Promise.all([
    renderMath(root, async () => (await gate, countingKatex as unknown as typeof import("katex"))),
    highlightCode(root, async () => (await gate, countingShiki as unknown as typeof import("shiki"))),
    renderMermaid(root, async () => (await gate, countingMermaid as unknown as typeof import("mermaid"))),
  ]);
  const first = preview(note);
  const second = preview(note);
  const both = Promise.all([run(first), run(second)]);
  release();
  await both;
  expect(renders).toEqual({ math: 1, code: 1, diagram: 1 });
  expect([first, second].map((root) => [root.querySelector(".math-inline annotation")?.textContent, root.querySelector("pre.shiki")?.textContent, root.querySelector(".mermaid-diagram svg")?.getAttribute("data-source")])).toEqual([
    ["o+v", "let overlap = 1;\n", "graph TD; O-->V\n"],
    ["o+v", "let overlap = 1;\n", "graph TD; O-->V\n"],
  ]);
});

test("a source edited while its pass waits is cached under the source the pass read", async () => {
  const root = preview("$m+n$\n\n```js\nlet read = 1;\n```\n");
  let release = (): void => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const passes = Promise.all([renderMath(root, async () => (await gate, import("katex"))), highlightCode(root, async () => (await gate, import("shiki")))]);
  const math = root.querySelector(".math-inline");
  const code = root.querySelector("pre > code");
  if (!math || !code) throw new Error("the note rendered no math or code");
  math.textContent = "m-n";
  code.textContent = "let edited = 2;\n";
  release();
  await passes;
  const later = preview("$m+n$\n\n```js\nlet read = 1;\n```\n");
  fillFromCache(later);
  expect([later.querySelector(".math-inline annotation")?.textContent, later.querySelector("pre.shiki")?.textContent]).toEqual(["m+n", "let read = 1;\n"]);
});

test("trimming keeps the output the preview shows and drops the rest, once the cache outgrows its slack", async () => {
  const shown = preview("$k_1$ and $k_2$\n");
  await renderMath(shown);
  await renderMath(preview("$k_3$\n"));
  const katex = (root: HTMLElement) => [...root.querySelectorAll(".math-inline")].map((element) => element.querySelector(".katex") !== null);
  trimCache(shown);
  const within = preview("$k_1$ and $k_2$ and $k_3$\n");
  fillFromCache(within);
  expect(katex(within)).toEqual([true, true, true]);
  trimCache(shown, 0);
  const trimmed = preview("$k_1$ and $k_2$ and $k_3$\n");
  fillFromCache(trimmed);
  expect(katex(trimmed)).toEqual([true, true, false]);
});

test("highlighted code and drawn diagrams keep the source line scroll sync reads", async () => {
  const fake = { default: { initialize: () => {}, render: async () => ({ svg: "<svg></svg>" }) } };
  const root = document.createElement("div");
  root.innerHTML = '<pre data-source-line="3"><code class="language-js">let onPre = 1;\n</code></pre><pre><code class="language-js" data-source-line="7">let onCode = 2;\n</code></pre><pre class="mermaid" data-source-line="9">graph TD; L-->M\n</pre>';
  await highlightCode(root);
  await renderMermaid(root, async () => fake as unknown as typeof import("mermaid"));
  expect([...root.children].map((element) => [element.className.split(" ")[0], element.getAttribute("data-source-line")])).toEqual([
    ["shiki", "3"],
    ["shiki", "7"],
    ["mermaid-diagram", "9"],
  ]);
});
