import type { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import type { LinkPeek } from "../bridge/protocol";
import type { ProfileName } from "../flavors/names";
import { type FollowedLink, linkAt } from "./follow";
import { drawReference } from "./reference";

/** A link to a note, as peekLink asks for it. */
export interface NoteLink {
  wikilink: boolean;
  target: string;
}

/** What the hover preview asks of the page (M24.23). */
export interface LinkPreviewHost {
  peek(link: NoteLink): Promise<LinkPeek>;
  fallbackProfile(): ProfileName;
}

/** A heading's slug, as a Markdown link's fragment names it: lower case, words joined by hyphens. */
const slug = (text: string) =>
  text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-");

/**
 * The section a link's heading names: its heading line and what follows, up to the next heading
 * of its level or above. A heading matches by its words or by its slug, and a # in a fenced block
 * is no heading. With no heading, or none that matches, the whole note.
 */
export function fromHeading(text: string, heading: string | undefined): string {
  if (heading === undefined) return text;
  const wanted = heading.trim().toLowerCase();
  const lines = text.split("\n");
  let fence: string | null = null;
  let start = -1;
  let level = 0;
  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at] ?? "";
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]?.[0];
    if (marker !== undefined) {
      if (fence === null) fence = marker;
      else if (fence === marker) fence = null;
      continue;
    }
    if (fence !== null) continue;
    const found = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(line);
    if (!found) continue;
    const depth = found[1]?.length ?? 0;
    if (start >= 0) {
      if (depth <= level) return lines.slice(start, at).join("\n");
    } else if ((found[2] ?? "").toLowerCase() === wanted || slug(found[2] ?? "") === wanted) {
      start = at;
      level = depth;
    }
  }
  return start < 0 ? text : lines.slice(start).join("\n");
}

/** The note a followed link names, or null for a web or mail address. */
export function noteLink(link: FollowedLink | null): NoteLink | null {
  if (link === null) return null;
  if (link.type === "openWikiLink") return { wikilink: true, target: link.target };
  return /^[a-z][a-z0-9+.-]*:/i.test(link.href) ? null : { wikilink: false, target: link.href };
}

/**
 * The one hover preview: a note drawn as the preview draws it, from the heading its link names,
 * in a popover under the link. A reply that comes after the pointer moved on is dropped, and the
 * pointer entering the popover cancels the close that leaving the link started.
 */
export class LinkPreview {
  readonly box = document.createElement("div");
  private key: string | null = null;
  private asked = 0;
  private opening: ReturnType<typeof setTimeout> | undefined;
  private closing: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly host: LinkPreviewHost) {
    this.box.className = "link-preview";
    this.box.setAttribute("role", "region");
    this.box.addEventListener("mouseenter", () => clearTimeout(this.closing));
    this.box.addEventListener("mouseleave", () => this.hide(150));
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" || !this.box.isConnected) return;
        this.hide();
        event.preventDefault();
        event.stopPropagation();
      },
      true,
    );
  }

  /** Shows the note `link` names under `at` after `delay` ms. The same link again keeps what shows. */
  show(link: NoteLink, at: { left: number; top: number }, delay = 0): void {
    clearTimeout(this.closing);
    const key = `${link.wikilink ? "wiki" : "href"}:${link.target}`;
    if (key === this.key) return;
    this.key = key;
    clearTimeout(this.opening);
    const ask = ++this.asked;
    this.opening = setTimeout(() => {
      void this.host.peek(link).then(
        (peek) => {
          if (ask === this.asked) this.fill(peek, at);
        },
        () => {
          if (ask === this.asked) this.fill({ problem: "Margin could not read that note." }, at);
        },
      );
    }, delay);
  }

  /** Takes the popover away, after `delay` ms when the pointer may be on its way into it. */
  hide(delay = 0): void {
    clearTimeout(this.closing);
    const close = () => {
      clearTimeout(this.opening);
      this.key = null;
      this.asked += 1;
      this.box.remove();
    };
    if (delay === 0) close();
    else this.closing = setTimeout(close, delay);
  }

  private fill(peek: LinkPeek, at: { left: number; top: number }): void {
    this.box.replaceChildren();
    if ("problem" in peek) {
      const problem = document.createElement("p");
      problem.className = "link-preview-problem";
      problem.textContent = peek.problem;
      this.box.append(problem);
      this.box.setAttribute("aria-label", "Link preview");
    } else {
      const title = document.createElement("div");
      title.className = "link-preview-title";
      title.textContent = peek.title;
      const body = document.createElement("div");
      body.className = "link-preview-body preview";
      this.box.append(title, body);
      this.box.setAttribute("aria-label", `Preview of ${peek.title}`);
      void drawReference(body, peek.id, fromHeading(peek.text, peek.heading), this.host.fallbackProfile());
    }
    document.body.append(this.box);
    const width = Math.min(320, window.innerWidth - 16);
    this.box.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - width - 8))}px`;
    this.box.style.top = `${Math.max(8, Math.min(at.top, window.innerHeight - 248))}px`;
  }
}

/**
 * ⌘ held while the pointer rests on a link to a note shows that note, as Obsidian's page preview
 * does in its editing view. Letting go of ⌘ closes it, and moving off the link closes it unless the
 * pointer goes into the popover.
 */
export function hoverPreviews(preview: LinkPreview): Extension {
  return ViewPlugin.define((view) => {
    let pointer: { x: number; y: number } | null = null;
    const look = (held: boolean) => {
      if (!held || pointer === null) return preview.hide();
      const pos = view.posAtCoords(pointer, false);
      // The pointer sits over the character after pos, or the one before it when left of pos.
      const box = view.coordsAtPos(pos, 1);
      const link = noteLink(linkAt(view.state, box && pointer.x < box.left && pos > 0 ? pos - 1 : pos));
      if (link === null) return preview.hide(150);
      const line = view.coordsAtPos(pos);
      preview.show(link, { left: pointer.x - 12, top: (line?.bottom ?? pointer.y) + 6 });
    };
    const move = (event: MouseEvent) => {
      pointer = { x: event.clientX, y: event.clientY };
      look(event.metaKey);
    };
    const leave = () => {
      pointer = null;
      preview.hide(150);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Meta") look(event.type === "keydown");
    };
    const press = () => preview.hide();
    view.contentDOM.addEventListener("mousemove", move);
    view.contentDOM.addEventListener("mouseleave", leave);
    view.contentDOM.addEventListener("mousedown", press);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    return {
      destroy() {
        view.contentDOM.removeEventListener("mousemove", move);
        view.contentDOM.removeEventListener("mouseleave", leave);
        view.contentDOM.removeEventListener("mousedown", press);
        window.removeEventListener("keydown", key);
        window.removeEventListener("keyup", key);
        preview.hide();
      },
    };
  });
}

/**
 * In the preview, resting on a link to a note shows that note, as Obsidian's page preview does
 * outside its editor. A click closes it, since the note it opens replaces the link under it.
 */
export function previewHovers(root: HTMLElement, preview: LinkPreview): void {
  root.addEventListener("mouseover", (event) => {
    const anchor = event.target instanceof Element ? event.target.closest("a") : null;
    if (!anchor || !root.contains(anchor)) return;
    const target = anchor.getAttribute("data-target");
    const link = anchor.classList.contains("wikilink") && target !== null ? { wikilink: true, target } : noteLink({ type: "openLink", href: anchor.getAttribute("href") ?? "" });
    if (link === null || link.target === "" || link.target === "#") return;
    const box = anchor.getBoundingClientRect();
    preview.show(link, { left: box.left, top: box.bottom + 6 }, 300);
  });
  root.addEventListener("mouseout", (event) => {
    const anchor = event.target instanceof Element ? event.target.closest("a") : null;
    if (!anchor) return;
    const into = event.relatedTarget instanceof Node ? event.relatedTarget : null;
    if (into && anchor.contains(into)) return;
    preview.hide(150);
  });
  root.addEventListener("mousedown", () => preview.hide());
}
