import type { RenderedHTML } from "./bridge/protocol";
import { forFormat, textFor } from "./flavors/conditional";
import { sheetFor } from "./editor/answers";
import { titleOf } from "./editor/wikilinks";
import type { Profile, TextDirection } from "./bridge/protocol";
import { createMarkdown } from "./flavors/profiles";
import { captionImages, resolveImages } from "./preview/images";
import { highlightCode, renderMath, renderMermaid } from "./preview/post-render";
import previewStyles from "./preview/preview.css?raw";
import { annotateAnswers, renderWithLines } from "./preview/calc-answers";
import { plainText } from "./plain-text";
import { markDirections } from "./preview/direction";
import { tableCaptions } from "./preview/table-caption";
import { noteLanguage } from "./editor/a11y-check";
import { type BlockStyle, type TaggedDocument, taggedBlocks } from "./tagged";
import { exportFrameDocument, exportSizing } from "./preview/html-blocks";
import { sanitize } from "./preview/sanitize";

// Black on white in any appearance, as print is. Math shows as MathML, which needs no fonts, so
// KaTeX's HTML half is hidden. The tokens come after the preview's styles, which set their own.
const exportStyles = `${previewStyles}
:root {
  color-scheme: light;
  --label: #000;
  --secondary-label: #444;
  --tertiary-label: #888;
  --hairline: #ccc;
  --code-surface: #f2f2f2;
  --search-term: rgba(0, 0, 0, 0.1);
  --selection: rgba(0, 0, 0, 0.12);
  --check: #444;
  --text-size: 15px;
}
body { margin: 0; background: #fff; color: #000; font: 15px/1.55 -apple-system, "Helvetica Neue", sans-serif; }
.preview { max-width: 46em; margin: 0 auto; padding: 32px 24px; font-size: var(--text-size); line-height: 1.55; }
.katex-html { display: none; }`;

const escapeText = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

/**
 * The note as one HTML document for copying, exporting and printing: rendered through the note's
 * flavor, sanitized, with math, code and diagrams drawn, task boxes disabled, and the preview's
 * styles inline. Images point at margin-file URLs, which native turns into data URLs.
 */
/** The note rendered as the export draws it, before its format's sections are chosen, with its title and language. */
async function renderedNote(noteId: string, text: string, profile: Profile, direction: TextDirection): Promise<{ holder: HTMLElement; title: string; lang: string }> {
  const holder = document.createElement("div");
  renderWithLines(createMarkdown(profile), text, holder);
  annotateAnswers(holder, sheetFor(text));
  for (const element of holder.querySelectorAll("[data-source-line]")) element.removeAttribute("data-source-line");
  resolveImages(holder, noteId);
  captionImages(holder);
  tableCaptions(holder);
  // M24.351: a note set one way reads that way throughout, and only Automatic reads each block.
  if (direction === "auto") markDirections(holder);
  await Promise.all([renderMath(holder), highlightCode(holder), renderMermaid(holder)]);
  return { holder, title: titleOf(noteId).title, lang: noteLanguage(text, navigator.language || "en") };
}

/**
 * M38.4: each HTML block as its markup, sanitized as raw HTML is in the preview, for every export but
 * the HTML file: PDF and print run no scripts, and rich text keeps no frame.
 */
function staticBlocks(root: Element): void {
  for (const block of root.querySelectorAll<HTMLElement>(".html-block")) {
    block.innerHTML = sanitize(decodeURIComponent(block.dataset.html ?? ""));
    block.removeAttribute("data-html");
  }
}

/** M38.4: each HTML block as a sandboxed frame whose document carries the block and its own policy, for Export as HTML. */
function liveBlocks(root: Element): void {
  for (const block of root.querySelectorAll<HTMLElement>(".html-block")) {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts allow-popups allow-popups-to-escape-sandbox");
    frame.className = "html-frame";
    frame.title = "HTML block";
    frame.setAttribute("style", "display: block; width: 100%; height: 150px; border: 0");
    frame.setAttribute("srcdoc", exportFrameDocument(decodeURIComponent(block.dataset.html ?? "")));
    block.replaceChildren(frame);
    block.removeAttribute("data-html");
  }
}

const pixels = (value: string) => Number.parseFloat(value) || 0;
const hex = (color: string) => {
  const parts = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(color);
  return parts ? `#${parts.slice(1, 4).map((part) => Number(part).toString(16).padStart(2, "0")).join("")}` : color;
};

/** What the page computed for a block: its first font family, size, weight, slant, color, line height, the space above and below, and its alignment. */
function styleOf(element: Element): BlockStyle {
  const style = getComputedStyle(element);
  const size = pixels(style.fontSize);
  const align = style.textAlign === "center" || style.textAlign === "justify" ? style.textAlign : style.textAlign === "right" || style.textAlign === "end" ? "right" : "left";
  return {
    font: (style.fontFamily.split(",")[0] ?? "").trim().replace(/^["']|["']$/g, ""),
    size,
    weight: Number(style.fontWeight) || 400,
    italic: style.fontStyle === "italic",
    color: hex(style.color),
    lineHeight: style.lineHeight === "normal" ? Math.round(size * 1.2) : pixels(style.lineHeight),
    before: pixels(style.marginTop),
    after: pixels(style.marginBottom),
    align,
  };
}

/**
 * Tagged PDF (M24.592): the note as the PDF export draws it, as a block list. The export's styles and
 * the template's CSS go in a shadow root, with their :root and body rules read as its host's, so the
 * computed styles are the export's and nothing reaches the page around it.
 */
export async function renderTagged(noteId: string, text: string, profile: Profile, css: string): Promise<TaggedDocument> {
  const { holder, title, lang } = await renderedNote(noteId, text, profile, "auto");
  staticBlocks(holder);
  forFormat(holder, "pdf");
  const host = document.createElement("div");
  host.style.cssText = "position: absolute; left: -10000px; top: 0; width: 46em; visibility: hidden";
  const shadow = host.attachShadow({ mode: "open" });
  const scoped = `${exportStyles}\n${css}`.replace(/:root\b/g, ":host").replace(/(^|[\s},])body(?=[\s{,.:#[])/g, "$1:host");
  const sheet = document.createElement("style");
  sheet.textContent = scoped;
  const article = document.createElement("article");
  article.className = "preview";
  article.setAttribute("lang", lang);
  article.append(...holder.childNodes);
  shadow.append(sheet, article);
  document.body.append(host);
  try {
    return { title, lang, blocks: taggedBlocks(article, styleOf) };
  } finally {
    host.remove();
  }
}

export async function renderDocument(noteId: string, text: string, profile: Profile, direction: TextDirection = "auto"): Promise<RenderedHTML> {
  const { holder, title, lang } = await renderedNote(noteId, text, profile, direction);
  const page = (body: Element, script = "") =>
    `<!doctype html><html lang="${escapeText(lang)}" data-export><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeText(title)}</title><style>${exportStyles}</style>${script}</head><body><article class="preview"${direction === "auto" ? "" : ` dir="${direction}"`}>${body.innerHTML}</article></body></html>`;
  // M38.4: Export as HTML gets a file of its own, whose blocks run in a browser, and every other export their markup.
  const file = holder.querySelector(".html-block") ? (holder.cloneNode(true) as Element) : null;
  staticBlocks(holder);
  // M24.48: each format keeps its own conditional sections, and PDF and Print get a copy of their own.
  const conditional = holder.querySelector(".conditional") !== null;
  const print = holder.cloneNode(true) as Element;
  forFormat(holder, "html");
  const rendered: RenderedHTML = { title, html: page(holder), text: plainText(conditional ? textFor(text, "html") : text, profile) };
  if (conditional) {
    forFormat(print, "pdf");
    rendered.print = page(print);
  }
  if (file) {
    forFormat(file, "html");
    liveBlocks(file);
    rendered.file = page(file, exportSizing);
  }
  return rendered;
}
