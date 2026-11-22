import type { MarkdownIt } from "markdown-it";

/**
 * M38.2: a ```{=html} fence, Pandoc's and Quarto's raw HTML block (D56), drawn in the preview as a
 * frame from html-frame.html, which native serves under "sandbox allow-scripts" and whose own policy
 * loads nothing from the network (D57). The page posts each frame its block's document, written in
 * after a prelude that gives it the preview's look and reports its height and its links.
 */

/** The look a block takes unless it styles body, html or :root itself. */
export interface FrameLook {
  font: string;
  color: string;
  link: string;
  code: string;
  scheme: "light" | "dark";
}

/** A frame grows to its block's height up to this, and scrolls past it. */
export const tallest = 4000;

/**
 * Claims each ```{=html} fence as a token of its own, before markdown-it-attrs reads its braces as
 * attributes and leaves a fence with no info string, and draws it as a block that holds its text
 * for the frame and as code beneath, which a frame covers and an export without one shows.
 */
export function htmlBlocks(md: MarkdownIt): void {
  md.core.ruler.after("block", "html_frame", (state) => {
    for (const token of state.tokens) {
      if (token.type !== "fence" || token.info.trim() !== "{=html}") continue;
      token.type = "html_frame";
      token.info = "";
    }
  });
  md.renderer.rules.html_frame = (tokens, idx, _options, _env, self) => {
    const token = tokens[idx];
    const text = token?.content ?? "";
    return `<div class="html-block"${token ? self.renderAttrs(token) : ""} data-html="${encodeURIComponent(text)}"><pre><code>${md.utils.escapeHtml(text)}</code></pre></div>\n`;
  };
}

/** A block whose CSS styles body, html or :root has brought its own look, as open-margins decides. */
export function ownLook(html: string): boolean {
  return [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].some(([, css]) => /(?:^|[\s,}])(?:body|html|:root)\b[^{}]*\{/.test(css ?? ""));
}

function lookCSS(look: FrameLook): string {
  return [
    `html { color-scheme: ${look.scheme}; background: transparent; }`,
    `body { margin: 0; font: ${look.font}; color: ${look.color}; overflow-wrap: anywhere; }`,
    "body > :first-child { margin-top: 0; } body > :last-child { margin-bottom: 0; }",
    `a { color: ${look.link}; }`,
    `code, kbd, samp, pre { font: ${look.code}; }`,
    "img, svg, video, canvas { max-width: 100%; height: auto; }",
    "table { border-collapse: collapse; } th, td { border: 1px solid color-mix(in srgb, currentColor 18%, transparent); padding: 0.3em 0.6em; }",
  ].join("\n");
}

/** Reports the document's height to the page whenever it changes. Run inside a prelude that defines `post`. */
const measure = `
  let last = -1;
  const measure = () => {
    const height = Math.ceil(Math.max(document.documentElement.getBoundingClientRect().height, document.body ? document.body.scrollHeight : 0));
    if (height === last) return;
    last = height;
    post({ marginHeight: height });
  };
  new ResizeObserver(measure).observe(document.documentElement);
  addEventListener("DOMContentLoaded", () => {
    if (document.body) new ResizeObserver(measure).observe(document.body);
    measure();
  });
  addEventListener("load", measure);`;

/**
 * Reports the document's height whenever it changes, scrolls a #id link inside the frame, and asks
 * the page to open any other link the user clicks. A block's script can post a link too, so the
 * prelude holds a key the page made for this frame, takes its own script element out before the
 * block is read, and sends the key only for a click the user made, which a script cannot dispatch.
 */
const prelude = (key: string) => `(() => {
  document.currentScript?.remove();
  const key = ${JSON.stringify(key)};
  const host = parent;
  const post = (message) => host.postMessage(message, "*");${measure}
  // The block's scripts run after this and can replace any method or getter on a prototype, so the
  // ones that read a click and its link are kept now (M38.F2). An event's isTrusted is its own.
  const targetOf = Object.getOwnPropertyDescriptor(Event.prototype, "target").get;
  const closest = Element.prototype.closest;
  const attribute = Element.prototype.getAttribute;
  const hrefOf = Object.getOwnPropertyDescriptor(HTMLAnchorElement.prototype, "href").get;
  const prevented = Object.getOwnPropertyDescriptor(Event.prototype, "defaultPrevented").get;
  const prevent = Event.prototype.preventDefault;
  const call = Function.prototype.call.bind(Function.prototype.call);
  document.addEventListener("click", (event) => {
    let link = null;
    try {
      link = call(closest, call(targetOf, event), "a[href]");
    } catch {}
    if (!link || call(prevented, event)) return;
    call(prevent, event);
    const href = call(attribute, link, "href") || "";
    if (href.startsWith("#")) document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView();
    else if (event.isTrusted) post({ marginLink: call(hrefOf, link), key });
  });
})();`;

/** The document a frame shows: the preview's look unless the block brings its own, the prelude with the frame's key, then the block. */
export function frameDocument(html: string, look: FrameLook, key = ""): string {
  const style = ownLook(html) ? "" : `<style>${lookCSS(look)}</style>`;
  return `<!doctype html><meta charset="utf-8">${style}<script>${prelude(key)}</script>${html}`;
}

/** What a block in an exported file loads: nothing from the network, and scripts and styles from the block itself. */
export const exportFramePolicy = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:";

/** An export is black on white in any appearance, so its blocks take that look. */
const exportLook: FrameLook = { font: '15px/1.55 -apple-system, "Helvetica Neue", sans-serif', color: "#000", link: "#000", code: '13px ui-monospace, Menlo, monospace', scheme: "light" };

/**
 * M38.4: a block's document in an exported HTML file, which a browser runs with no Margin around it:
 * its own policy, links that open in a new tab, the export's look unless the block brings its own,
 * and a script that reports its height to the file's own.
 */
export function exportFrameDocument(html: string): string {
  const style = ownLook(html) ? "" : `<style>${lookCSS(exportLook)}</style>`;
  const report = `(() => {
  const host = parent;
  const post = (message) => host.postMessage(message, "*");${measure}
})();`;
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${exportFramePolicy}"><base target="_blank">${style}<script>${report}</script>${html}`;
}

/** The exported file's own script, which sizes each block's frame to the height it reports. */
export const exportSizing = `<script>addEventListener("message", (event) => { for (const frame of document.querySelectorAll("iframe.html-frame")) if (frame.contentWindow === event.source && typeof event.data?.marginHeight === "number") frame.style.height = Math.min(Math.max(0, Math.ceil(event.data.marginHeight)), ${tallest}) + "px"; });</script>`;

/** The preview's type and colors, read when a frame is made. */
export function lookOf(preview: Element): FrameLook {
  const style = getComputedStyle(preview);
  const sample = (tag: string): CSSStyleDeclaration => {
    const element = document.createElement(tag);
    if (element instanceof HTMLAnchorElement) element.href = "#";
    preview.append(element);
    const computed = getComputedStyle(element);
    const copy = { color: computed.color, fontSize: computed.fontSize, fontFamily: computed.fontFamily } as CSSStyleDeclaration;
    element.remove();
    return copy;
  };
  const link = sample("a");
  const code = sample("code");
  return {
    font: `${style.fontSize}/${style.lineHeight} ${style.fontFamily}`,
    color: style.color,
    link: link.color,
    code: `${code.fontSize} ${code.fontFamily}`,
    scheme: typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
  };
}

interface FrameState {
  document: string;
  written: boolean;
  /** What the prelude sends with a link the user clicked. */
  key: string;
}

const states = new WeakMap<HTMLIFrameElement, FrameState>();
const waiting = new WeakMap<HTMLElement, number>();

function shell(): string {
  return new URL("html-frame.html", document.baseURI).href;
}

function makeFrame(block: HTMLElement, source: string, look: FrameLook, behind: boolean): void {
  const frame = document.createElement("iframe");
  // The sandbox goes on before the frame loads anything, and never with allow-same-origin.
  frame.setAttribute("sandbox", "allow-scripts");
  frame.className = behind ? "html-frame behind" : "html-frame";
  frame.title = "HTML block";
  frame.dataset.source = source;
  const key = [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  states.set(frame, { document: frameDocument(decodeURIComponent(source), look, key), written: false, key });
  frame.src = shell();
  block.append(frame);
  // A frame that never reports, such as one whose script loops, still takes its place.
  if (behind) setTimeout(() => swap(frame), 2000);
}

function swap(frame: HTMLIFrameElement): void {
  const block = frame.parentElement;
  if (!block || !frame.classList.contains("behind")) return;
  for (const other of block.querySelectorAll(":scope > iframe.html-frame")) if (other !== frame) other.remove();
  frame.classList.remove("behind");
}

let held = false;
let clean: (html: string) => string = () => "";

/**
 * Whether the open note's blocks draw without their scripts, since one stopped the page answering
 * (M38.F1), and the preview's sanitizer for their markup, which the page passes in so that this module,
 * which the flavors load, needs no DOM.
 */
export function holdScripts(hold: boolean, sanitize: (html: string) => string): void {
  held = hold;
  clean = sanitize;
}

/** What a held block says, under its markup. */
export const heldLine = "Margin stopped this note's HTML blocks from running, since one kept Margin from answering. They run again when Margin opens next.";

/** A held block shows its markup as raw HTML shows, sanitized, with a line that says why, and no frame. */
function drawHeld(block: HTMLElement): void {
  for (const frame of block.querySelectorAll(":scope > iframe.html-frame")) frame.remove();
  const source = block.dataset.html ?? "";
  if (block.querySelector(":scope > .html-held")?.getAttribute("data-source") === source) return;
  block.querySelector(":scope > .html-held")?.remove();
  const shown = document.createElement("div");
  shown.className = "html-held";
  shown.setAttribute("data-source", source);
  shown.innerHTML = clean(decodeURIComponent(source));
  const line = document.createElement("p");
  line.className = "html-held-line";
  line.textContent = heldLine;
  shown.append(line);
  block.append(shown);
}

/**
 * Gives an HTML block a frame showing its text. A block whose text changed is drawn again in a frame
 * behind the one shown, `delayMs` after its last change, and the two swap once the new one has
 * drawn, so an edit neither flashes nor jumps.
 */
export function drawHTMLBlock(block: HTMLElement, look: () => FrameLook, delayMs = 250): void {
  if (held) return drawHeld(block);
  const source = block.dataset.html ?? "";
  const frames = [...block.querySelectorAll<HTMLIFrameElement>(":scope > iframe.html-frame")];
  const shown = frames.find((frame) => !frame.classList.contains("behind"));
  if (!shown) {
    if (frames.length === 0) makeFrame(block, source, look(), false);
    return;
  }
  clearTimeout(waiting.get(block));
  if (shown.dataset.source === source) {
    for (const frame of frames) if (frame !== shown) frame.remove();
    return;
  }
  waiting.set(
    block,
    window.setTimeout(() => {
      if (block.dataset.html !== source) return;
      for (const frame of block.querySelectorAll(":scope > iframe.html-frame.behind")) frame.remove();
      makeFrame(block, source, look(), true);
    }, delayMs),
  );
}

/** Gives each HTML block under `root` its frame. */
export function drawHTMLBlocks(root: ParentNode, look: () => FrameLook, delayMs = 250): void {
  for (const block of root.querySelectorAll<HTMLElement>(".html-block")) drawHTMLBlock(block, look, delayMs);
}

/**
 * Hears the frames this page made, and no others: the shell's ready, which gets the block's
 * document once, a height, and a link with the frame's key, which only a click the user made in
 * the frame sends. The page's own user activation does not do, since typing in the note gives it
 * one while a block's script starts again (M38.2).
 */
export function listenToFrames(events: EventTarget, openLink: (href: string) => void): void {
  events.addEventListener("message", (event) => {
    if (!(event instanceof MessageEvent)) return;
    const frame = [...document.querySelectorAll<HTMLIFrameElement>("iframe.html-frame")].find((one) => one.contentWindow === event.source);
    const state = frame ? states.get(frame) : undefined;
    if (!frame || !state) return;
    const data: unknown = event.data;
    if (typeof data !== "object" || data === null) return;
    if ("marginShell" in data && !state.written) {
      state.written = true;
      frame.contentWindow?.postMessage({ marginBlock: state.document }, "*");
    } else if ("marginHeight" in data && typeof data.marginHeight === "number" && Number.isFinite(data.marginHeight)) {
      frame.style.height = `${Math.min(Math.max(0, Math.ceil(data.marginHeight)), tallest)}px`;
      swap(frame);
    } else if ("marginLink" in data && typeof data.marginLink === "string" && "key" in data && data.key === state.key && /^(?:https?|mailto):/i.test(data.marginLink)) {
      openLink(data.marginLink);
    }
  });
}
