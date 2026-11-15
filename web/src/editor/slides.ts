import type { Command, EditorView } from "@codemirror/view";
import { frontMatterEnd, headingDividerOf } from "../flavors/front-matter";
import type { ProfileName } from "../flavors/names";
import { editorParser } from "./syntax";

/** Where one slide's text starts and ends in the note. */
export interface SlideRange {
  readonly from: number;
  readonly to: number;
}

const headingLevel = (name: string): number | undefined => {
  const level = /^(?:ATX|Setext)Heading(\d)$/.exec(name)?.[1];
  return level === undefined ? undefined : Number(level);
};

/**
 * The note's slides (M24.34): split at each thematic break at the top level, as Marpit splits at a
 * horizontal rule, after the front matter, and before each heading at the `headingDivider` level
 * or above. A slide holds its text without the blank lines around it, and an empty one is passed over.
 */
export function slidesOf(text: string, profile: ProfileName): SlideRange[] {
  const divider = headingDividerOf(text);
  const slides: SlideRange[] = [];
  const add = (from: number, to: number) => {
    while (from < to && /\s/.test(text[from] ?? "")) from += 1;
    while (to > from && /\s/.test(text[to - 1] ?? "")) to -= 1;
    if (from < to) slides.push({ from, to });
  };
  let start = frontMatterEnd(text);
  for (let node = editorParser(profile).parse(text).topNode.firstChild; node; node = node.nextSibling) {
    if (node.to <= start) continue;
    if (node.name === "HorizontalRule") {
      add(start, node.from);
      start = node.to;
      continue;
    }
    const level = headingLevel(node.name);
    if (divider !== undefined && level !== undefined && level <= divider) {
      add(start, node.from);
      start = node.from;
    }
  }
  add(start, text.length);
  return slides;
}

/** The slide that holds `pos`, the next one for a position between slides, or the last. */
export function slideAt(slides: readonly SlideRange[], pos: number): number {
  const index = slides.findIndex(({ to }) => pos <= to);
  return index < 0 ? Math.max(slides.length - 1, 0) : index;
}

/** What a presentation asks of the page: a slide drawn as the preview draws, the flavor, and a notice. */
export interface SlidesHost {
  render(text: string): Promise<Node[]>;
  profile(): ProfileName;
  /** The note's direction when it is set one way, or undefined for Automatic (M24.351). */
  direction(): "ltr" | "rtl" | undefined;
  notice(text: string): void;
}

let host: SlidesHost | undefined;

export function connectSlides(next: SlidesHost): void {
  host = next;
}

/** A slide is laid out at this size and scaled to fit the panel, so its type keeps its proportions. */
const width = 960;
const height = 540;

/**
 * Start Presentation (M24.34): the note's slides over the panel, opening on the one that holds the
 * caret. The presentation takes the keys, so none reaches the note, and leaving gives the editor
 * the keys back with its caret and scroll as they were.
 */
export const startPresentation: Command = (view) => {
  if (!host) return false;
  const text = view.state.doc.toString();
  const slides = slidesOf(text, host.profile());
  if (slides.length === 0) {
    host.notice("This note has nothing to present.");
    return true;
  }
  present(view, host, text, slides, slideAt(slides, view.state.selection.main.head));
  return true;
};

function present(view: EditorView, shown: SlidesHost, text: string, slides: readonly SlideRange[], first: number): void {
  const overlay = document.createElement("div");
  overlay.className = "slides";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Presentation");
  overlay.tabIndex = -1;
  const frame = document.createElement("div");
  frame.className = "slide-frame";
  const slide = document.createElement("article");
  slide.className = "preview slide";
  const direction = shown.direction();
  if (direction) slide.dir = direction;
  const count = document.createElement("div");
  count.className = "slide-count";
  frame.append(slide, count);
  const close = document.createElement("button");
  close.type = "button";
  close.className = "slide-close";
  close.setAttribute("aria-label", "Close presentation");
  close.textContent = "×";
  overlay.append(frame, close);

  let index = first;
  let drawing = 0;
  const show = (next: number) => {
    index = Math.min(Math.max(next, 0), slides.length - 1);
    count.textContent = `${index + 1} / ${slides.length}`;
    const range = slides[index];
    if (!range) return;
    const ticket = (drawing += 1);
    void shown.render(text.slice(range.from, range.to)).then((nodes) => {
      if (ticket === drawing) slide.replaceChildren(...nodes);
    });
  };
  const fit = () => {
    const scale = Math.min(overlay.clientWidth / width, overlay.clientHeight / height) * 0.92;
    frame.style.setProperty("--slide-scale", String(scale));
  };
  const resized = new ResizeObserver(fit);
  const leave = () => {
    resized.disconnect();
    overlay.remove();
    view.focus();
  };
  overlay.addEventListener("keydown", (event) => {
    const moves: Record<string, () => number> = {
      ArrowRight: () => index + 1,
      PageDown: () => index + 1,
      ArrowLeft: () => index - 1,
      PageUp: () => index - 1,
      " ": () => (event.shiftKey ? index - 1 : index + 1),
      Home: () => 0,
      End: () => slides.length - 1,
    };
    const move = moves[event.key];
    if (event.key === "Escape") leave();
    else if (move) show(move());
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  close.addEventListener("click", leave);

  document.body.append(overlay);
  resized.observe(overlay);
  fit();
  show(first);
  overlay.focus();
}
