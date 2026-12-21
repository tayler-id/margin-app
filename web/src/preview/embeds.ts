import type { LinkPeek } from "../bridge/protocol";
import { fromHeading } from "../editor/link-preview";
import { drawReference } from "../editor/reference";
import type { ProfileName } from "../flavors/names";

// M24.25: a note embed drawn in the preview, read again whenever native says the notes changed.

/** What an embed asks of the page. */
export interface EmbedHost {
  /** The note a wikilink's target names, through peekLink. */
  peek(target: string): Promise<LinkPeek>;
  currentId(): string;
  fallbackProfile(): ProfileName;
}

/** The target of the note embed a paragraph holds alone, or null when it holds more or embeds an image. */
export function loneEmbed(paragraph: Element): string | null {
  if (paragraph.tagName !== "P") return null;
  const held = [...paragraph.childNodes].filter((node) => node.nodeType !== Node.TEXT_NODE || (node.textContent ?? "").trim() !== "");
  const only = held[0];
  if (held.length !== 1 || !(only instanceof HTMLAnchorElement) || !only.classList.contains("wikilink") || !only.classList.contains("embed")) return null;
  return only.dataset.target ?? null;
}

/** Counts each block's reads, so a reply a newer read overtook is dropped. */
const reads = new WeakMap<HTMLElement, number>();

function say(body: HTMLElement, words: string): void {
  const line = document.createElement("p");
  line.className = "note-embed-problem";
  line.textContent = words;
  body.replaceChildren(line);
}

function read(block: HTMLElement, host: EmbedHost): void {
  const body = block.querySelector<HTMLElement>(".note-embed-body");
  if (!body) return;
  const count = (reads.get(block) ?? 0) + 1;
  reads.set(block, count);
  void host.peek(block.dataset.target ?? "").then(
    (peek) => {
      if (reads.get(block) !== count) return;
      if ("problem" in peek) return say(body, peek.problem);
      if (peek.id === host.currentId()) return say(body, "A note cannot embed itself.");
      void drawReference(body, peek.id, fromHeading(peek.text, peek.heading), host.fallbackProfile());
    },
    () => {
      if (reads.get(block) === count) say(body, "Margin could not read that note.");
    },
  );
}

/**
 * The block an embed draws into: an Embedded kicker and the source's name, which opens it as an
 * embed's link does, over the note's text, so it never reads as text pasted into the note.
 */
function embedBlock(target: string): HTMLElement {
  const label = target.replace("#", " > ");
  const block = document.createElement("div");
  block.className = "note-embed";
  block.dataset.target = target;
  block.setAttribute("role", "group");
  block.setAttribute("aria-label", `Embedded from ${label}`);
  const head = document.createElement("div");
  head.className = "note-embed-head";
  const kicker = document.createElement("span");
  kicker.className = "note-embed-kicker";
  kicker.textContent = "Embedded";
  const source = document.createElement("a");
  source.className = "wikilink embed note-embed-source";
  source.href = "#";
  source.dataset.target = target;
  source.textContent = label;
  head.append(kicker, source);
  const body = document.createElement("div");
  body.className = "note-embed-body";
  block.append(head, body);
  return block;
}

/**
 * The preview's pass: each paragraph that holds only a note embed gets its block drawn after it,
 * and the paragraph hides. An embed inside an embedded note stays a link, so no note draws itself
 * through another.
 */
export function renderEmbeds(root: Element, host: EmbedHost): void {
  for (const paragraph of root.querySelectorAll("p")) {
    if (paragraph.closest(".note-embed")) continue;
    const target = loneEmbed(paragraph);
    if (target === null) continue;
    const next = paragraph.nextElementSibling;
    if (next instanceof HTMLElement && next.classList.contains("note-embed") && next.dataset.target === target) continue;
    const block = embedBlock(target);
    paragraph.after(block);
    paragraph.classList.add("embed-drawn");
    read(block, host);
  }
}

/** Reads every embed in `root` again, as a note it draws may have changed. */
export function redrawEmbeds(root: Element, host: EmbedHost): void {
  for (const block of root.querySelectorAll<HTMLElement>(".note-embed")) read(block, host);
}
