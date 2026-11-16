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
export async function renderDocument(noteId: string, text: string, profile: Profile, direction: TextDirection = "auto"): Promise<RenderedHTML> {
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
  const title = titleOf(noteId).title;
  const lang = noteLanguage(text, navigator.language || "en");
  const page = (body: Element) =>
    `<!doctype html><html lang="${escapeText(lang)}" data-export><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeText(title)}</title><style>${exportStyles}</style></head><body><article class="preview"${direction === "auto" ? "" : ` dir="${direction}"`}>${body.innerHTML}</article></body></html>`;
  // M24.48: each format keeps its own conditional sections, and PDF and Print get a copy of their own.
  const conditional = holder.querySelector(".conditional") !== null;
  const print = holder.cloneNode(true) as Element;
  forFormat(holder, "html");
  const rendered: RenderedHTML = { title, html: page(holder), text: plainText(conditional ? textFor(text, "html") : text, profile) };
  if (conditional) {
    forFormat(print, "pdf");
    rendered.print = page(print);
  }
  return rendered;
}
