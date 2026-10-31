import type { BundledLanguage, Highlighter } from "shiki";

// The preview's post-render passes. Each loads its library only when the preview holds
// something for it, so a note without math, code or diagrams never loads KaTeX, Shiki or Mermaid.

export type Load<T> = () => Promise<T>;

/** Renders `.math-inline` and `.math-display` elements with KaTeX, keeping the TeX in the MathML annotation. */
export async function renderMath(root: ParentNode, load: Load<typeof import("katex")> = () => import("katex")): Promise<void> {
  const targets = [...root.querySelectorAll<HTMLElement>(".math-inline, .math-display")].filter((element) => element.dataset.rendered === undefined);
  if (targets.length === 0) return;
  const { default: katex } = await load();
  for (const element of targets) {
    const tex = element.textContent ?? "";
    element.innerHTML = katex.renderToString(tex, { displayMode: element.classList.contains("math-display"), throwOnError: false, output: "htmlAndMathml" });
    element.dataset.rendered = "";
  }
}

const highlighters = new WeakMap<object, Promise<Highlighter>>();

/**
 * Highlights fenced code whose language Shiki knows, for light and dark at once, with its
 * JavaScript regex engine, since the page's CSP leaves no room for WebAssembly. Each language
 * loads the first time a note uses it. Other code stays as it is.
 */
export async function highlightCode(root: ParentNode, load: Load<typeof import("shiki")> = () => import("shiki")): Promise<void> {
  const blocks = [...root.querySelectorAll<HTMLElement>("pre > code[class*='language-']")];
  if (blocks.length === 0) return;
  const shiki = await load();
  let ready = highlighters.get(shiki);
  if (!ready) {
    ready = shiki.createHighlighter({ themes: ["github-light", "github-dark"], langs: [], engine: shiki.createJavaScriptRegexEngine() });
    highlighters.set(shiki, ready);
  }
  const highlighter = await ready;
  for (const code of blocks) {
    const language = /(?:^|\s)language-(\S+)/.exec(code.className)?.[1];
    const pre = code.parentElement;
    if (!language || !pre || !Object.hasOwn(shiki.bundledLanguages, language)) continue;
    await highlighter.loadLanguage(language as BundledLanguage);
    const template = document.createElement("template");
    template.innerHTML = highlighter.codeToHtml(code.textContent ?? "", { lang: language, themes: { light: "github-light", dark: "github-dark" } });
    const highlighted = template.content.firstElementChild;
    if (highlighted) pre.replaceWith(highlighted);
  }
}

let diagrams = 0;

/** Turns each `pre.mermaid` into the SVG Mermaid draws for it, in Mermaid's greyscale theme. A diagram that fails keeps its source and the reason. */
export async function renderMermaid(root: ParentNode, load: Load<typeof import("mermaid")> = () => import("mermaid")): Promise<void> {
  const blocks = [...root.querySelectorAll<HTMLElement>("pre.mermaid")];
  if (blocks.length === 0) return;
  const { default: mermaid } = await load();
  const dark = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "neutral" });
  for (const pre of blocks) {
    try {
      diagrams += 1;
      const { svg } = await mermaid.render(`margin-mermaid-${diagrams}`, pre.textContent ?? "");
      const diagram = document.createElement("div");
      diagram.className = "mermaid-diagram";
      diagram.innerHTML = svg;
      pre.replaceWith(diagram);
    } catch (error) {
      pre.dataset.error = error instanceof Error ? error.message : String(error);
    }
  }
}
