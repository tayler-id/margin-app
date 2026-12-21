import type { BundledLanguage, Highlighter } from "shiki";
import { marginDark, marginLight } from "./code-themes";

// The preview's post-render passes. Each loads its library only when the preview holds
// something for it, so a note without math, code or diagrams never loads KaTeX, Shiki or Mermaid.
//
// Every result is cached by its source, so a block built again fills unchanged math, code and
// diagrams before the morph and the morph keeps their nodes. A pass awaits its library while
// newer renders may morph the same elements, so it writes only into an element that still
// holds the source it read.

export type Load<T> = () => Promise<T>;

type Entry = { html: string; failed: boolean };

const cache = new Map<string, Entry>();
/** The cache key of the output each element shows, so trimming keeps what is on screen. */
const showing = new WeakMap<Element, string>();
let shownLastTrim = 0;

function remember(key: string, html: string, failed = false): void {
  cache.set(key, { html, failed });
}

function recall(key: string): Entry | undefined {
  return cache.get(key);
}

/**
 * Drops cached output that no element under `root` shows, once the cache holds more than twice
 * what `root` showed at the last trim plus `slack`. Typing inside math or code caches every
 * intermediate source, and this keeps that from growing without bound.
 */
export function trimCache(root: ParentNode, slack = 64): void {
  if (cache.size <= 2 * shownLastTrim + slack) return;
  const shown = new Set<string>();
  for (const element of root.querySelectorAll(".math-inline, .math-display, pre.shiki, .mermaid-diagram, pre.mermaid")) {
    const key = showing.get(element);
    if (key !== undefined) shown.add(key);
  }
  for (const key of cache.keys()) if (!shown.has(key)) cache.delete(key);
  shownLastTrim = shown.size;
}

const rendering = new Map<string, Promise<void>>();

/** The cached output for `key`, rendering it at most once however many passes ask while it renders. */
async function once(key: string, render: () => Promise<{ html: string; failed: boolean }>): Promise<Entry | undefined> {
  if (!cache.has(key)) {
    let running = rendering.get(key);
    if (!running) {
      running = render()
        .then(({ html, failed }) => remember(key, html, failed))
        .finally(() => rendering.delete(key));
      rendering.set(key, running);
    }
    await running;
  }
  return recall(key);
}

function fragment(html: string): Element | null {
  const template = document.createElement("template");
  template.innerHTML = html;
  return template.content.firstElementChild;
}

/** An equation's number is part of its drawing (M24.15), so the same TeX under another number is drawn again. */
function mathKey(element: HTMLElement): string {
  return `${element.classList.contains("math-display") ? "display" : "inline"}\n${element.dataset.number ?? ""}\n${element.textContent ?? ""}`;
}

function languageOf(code: Element): string | undefined {
  return /(?:^|\s)language-(\S+)/.exec(code.className)?.[1];
}

function codeKey(language: string, code: Element): string {
  return `code\n${language}\n${code.textContent ?? ""}`;
}

function theme(): "dark" | "neutral" {
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "neutral";
}

function diagramKey(pre: Element, look: string): string {
  return `mermaid\n${look}\n${pre.textContent ?? ""}`;
}

function unrenderedMath(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(".math-inline, .math-display")].filter((element) => element.dataset.rendered === undefined);
}

/** Moves the source line scroll sync reads from the element a pass replaces onto its replacement. */
function keepSourceLine(from: Element, to: Element): void {
  const line = from.getAttribute("data-source-line") ?? from.querySelector("code")?.getAttribute("data-source-line");
  if (line !== null && line !== undefined) to.setAttribute("data-source-line", line);
}

/**
 * Marks each entity Mermaid drew in a schema's diagram with the name on it, as `data-entity`, so a
 * click can find its table (M22.2), and gives the names in the order drawn. Mermaid's strict level
 * has no click handlers of its own, and its group names are not a promise, so a page test draws a
 * real diagram and fails when a table has no group here.
 */
export function markEntities(diagram: Element): string[] {
  const names: string[] = [];
  for (const node of diagram.querySelectorAll("g.nodes > g.node")) {
    // An entity with columns has its name in the label marked as the name. One without has a single label.
    const label = node.querySelector(":scope > g.label.name") ?? node.querySelector(":scope > g.label");
    const name = (label?.textContent ?? "").replace(/\s+/g, " ").trim();
    if (name === "") continue;
    node.setAttribute("data-entity", name);
    names.push(name);
  }
  return names;
}

function placeDiagram(pre: HTMLElement, svg: string, key: string): void {
  const diagram = document.createElement("div");
  // What else the block was marked as, such as a schema's own diagram, stays on what replaces it.
  diagram.className = ["mermaid-diagram", ...[...pre.classList].filter((name) => name !== "mermaid")].join(" ");
  diagram.innerHTML = svg;
  if (diagram.classList.contains("schema-diagram")) markEntities(diagram);
  showing.set(diagram, key);
  keepSourceLine(pre, diagram);
  pre.replaceWith(diagram);
}

function placeCode(pre: Element, html: string, key: string): void {
  const highlighted = fragment(html);
  if (!highlighted) return;
  showing.set(highlighted, key);
  keepSourceLine(pre, highlighted);
  pre.replaceWith(highlighted);
}

function placeMath(element: HTMLElement, html: string, key: string): void {
  element.innerHTML = html;
  element.dataset.rendered = "";
  showing.set(element, key);
}

function placeFailure(pre: HTMLElement, reason: string, key: string): void {
  pre.dataset.error = reason;
  showing.set(pre, key);
}

/** Fills math, code and diagrams whose source an earlier render already turned into output. */
/** `claimed` names the languages a plugin draws (M32.5), whose blocks no cached highlight may take. */
export function fillFromCache(root: ParentNode, claimed: (language: string) => boolean = () => false): void {
  for (const element of unrenderedMath(root)) {
    const key = mathKey(element);
    const hit = recall(key);
    if (hit) placeMath(element, hit.html, key);
  }
  for (const code of root.querySelectorAll("pre > code[class*='language-']")) {
    const language = languageOf(code);
    if (language !== undefined && claimed(language)) continue;
    const key = language === undefined ? undefined : codeKey(language, code);
    const hit = key === undefined ? undefined : recall(key);
    if (key !== undefined && hit && code.parentElement) placeCode(code.parentElement, hit.html, key);
  }
  const look = theme();
  for (const pre of root.querySelectorAll<HTMLElement>("pre.mermaid")) {
    const key = diagramKey(pre, look);
    const hit = recall(key);
    if (!hit) continue;
    if (hit.failed) placeFailure(pre, hit.html, key);
    else placeDiagram(pre, hit.html, key);
  }
}

/** Renders `.math-inline` and `.math-display` elements with KaTeX, keeping the TeX in the MathML annotation. */
export async function renderMath(root: Element, load: Load<typeof import("katex")> = () => import("katex")): Promise<void> {
  // A numbered equation gets its number as KaTeX's own tag, which KaTeX draws at the equation's right in parentheses.
  const numbered = (element: HTMLElement): string => (element.dataset.number === undefined ? "" : `\\tag{${element.dataset.number}}`);
  const jobs = unrenderedMath(root).map((element) => ({ element, tex: `${element.textContent ?? ""}${numbered(element)}`, displayMode: element.classList.contains("math-display"), key: mathKey(element) }));
  if (jobs.length === 0) return;
  const { default: katex } = await load();
  for (const { element, tex, displayMode, key } of jobs) {
    const entry = await once(key, async () => ({ html: katex.renderToString(tex, { displayMode, throwOnError: false, output: "htmlAndMathml" }), failed: false }));
    if (!entry || element.dataset.rendered !== undefined || mathKey(element) !== key) continue;
    placeMath(element, entry.html, key);
  }
}

const highlighters = new WeakMap<object, Promise<Highlighter>>();

/**
 * Highlights fenced code whose language Shiki knows, in Margin's grey themes for light and dark at once, with its
 * JavaScript regex engine, since the page's CSP leaves no room for WebAssembly. Each language
 * loads the first time a note uses it. Other code stays as it is.
 */
export async function highlightCode(root: Element, load: Load<typeof import("shiki")> = () => import("shiki"), claimed: (language: string) => boolean = () => false): Promise<void> {
  const jobs = [...root.querySelectorAll<HTMLElement>("pre > code[class*='language-']")].flatMap((code) => {
    const language = languageOf(code);
    const pre = code.parentElement;
    return language && pre && !claimed(language) ? [{ code, pre, language, source: code.textContent ?? "", key: codeKey(language, code) }] : [];
  });
  if (jobs.length === 0) return;
  const shiki = await load();
  let ready = highlighters.get(shiki);
  if (!ready) {
    ready = shiki.createHighlighter({ themes: [marginLight, marginDark], langs: [], engine: shiki.createJavaScriptRegexEngine() });
    highlighters.set(shiki, ready);
  }
  const highlighter = await ready;
  for (const { code, pre, language, source, key } of jobs) {
    if (!Object.hasOwn(shiki.bundledLanguages, language)) continue;
    const entry = await once(key, async () => {
      await highlighter.loadLanguage(language as BundledLanguage);
      return { html: highlighter.codeToHtml(source, { lang: language, themes: { light: "margin-light", dark: "margin-dark" } }), failed: false };
    });
    if (!entry || !root.contains(pre) || code.parentElement !== pre || languageOf(code) !== language || codeKey(language, code) !== key) continue;
    placeCode(pre, entry.html, key);
  }
}

type Mermaid = (typeof import("mermaid"))["default"];

let diagrams = 0;

let turn: Promise<unknown> = Promise.resolve();

/**
 * One diagram drawn under its own settings. Mermaid keeps its settings in one place and a
 * drawing reads them as it goes, so one drawing runs at a time, and each sets the theme and the
 * kind of label first. A drawing that began under the preview's settings never ends under a
 * file's, or the other way round.
 */
function draw(mermaid: Mermaid, settings: { theme: "dark" | "neutral"; htmlLabels: boolean }, source: string): Promise<string> {
  const drawn = turn.then(async () => {
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict", ...settings });
    diagrams += 1;
    return (await mermaid.render(`margin-mermaid-${diagrams}`, source)).svg;
  });
  turn = drawn.catch(() => undefined);
  return drawn;
}

/**
 * A diagram drawn for a file (M24.14): in the neutral theme whatever the appearance, since a file
 * is opened anywhere, and with its labels as SVG text, so the file needs nothing but an SVG
 * reader, where the preview's drawing holds HTML inside the SVG. A diagram Mermaid cannot read
 * gives the reason.
 */
export async function drawForFile(source: string, load: Load<typeof import("mermaid")> = () => import("mermaid")): Promise<{ svg: string } | { error: string }> {
  const { default: mermaid } = await load();
  try {
    return { svg: await draw(mermaid, { theme: "neutral", htmlLabels: false }, source) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/** Turns each `pre.mermaid` into the SVG Mermaid draws for it, in Mermaid's greyscale theme. A diagram that fails keeps its source and the reason. */
export async function renderMermaid(root: Element, load: Load<typeof import("mermaid")> = () => import("mermaid")): Promise<void> {
  const look = theme();
  const jobs = [...root.querySelectorAll<HTMLElement>("pre.mermaid")].map((pre) => ({ pre, source: pre.textContent ?? "", key: diagramKey(pre, look) }));
  if (jobs.length === 0) return;
  const { default: mermaid } = await load();
  for (const { pre, source, key } of jobs) {
    const entry = await once(key, async () => {
      try {
        return { html: await draw(mermaid, { theme: look, htmlLabels: true }, source), failed: false };
      } catch (error) {
        return { html: error instanceof Error ? error.message : String(error), failed: true };
      }
    });
    if (!entry || !root.contains(pre) || diagramKey(pre, look) !== key) continue;
    if (entry.failed) placeFailure(pre, entry.html, key);
    else placeDiagram(pre, entry.html, key);
  }
}
