import { blockLine, isBlockMark } from "./blocks";

// Clicks in the preview: a task checkbox toggles its line in the source, an entity in a schema's
// diagram goes to its table, and a link goes to native the way ⌘-click in the editor does, so the
// preview never navigates away from itself.

/** The 0-based source line of the block element around `element`, from its offset and its block's start line. */
export function sourceLineOf(element: Element, root: Element): number | undefined {
  const holder = element.closest("[data-source-line]");
  let top: Node | null = element;
  while (top && top.parentNode !== root) top = top.parentNode;
  if (!holder || !top || !root.contains(holder)) return undefined;
  for (let node: Node | null = top; node; node = node.previousSibling) {
    if (!isBlockMark(node)) continue;
    const line = blockLine(node);
    return line === undefined ? undefined : line + Number(holder.getAttribute("data-source-line"));
  }
  return undefined;
}

const taskMarker = /^((?:[ \t]*>)*[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+\[)([ xX])\]/;

/** Where the box character of a task item sits on `line`, and what it toggles to, if the line is a task item. */
export function taskToggle(line: string): { at: number; insert: string } | undefined {
  const match = taskMarker.exec(line);
  if (!match?.[1] || match[2] === undefined) return undefined;
  return { at: match[1].length, insert: match[2] === " " ? "x" : " " };
}

/** The id a `#` link names, decoded, or as written when a percent sign in it starts no escape (M6-P3-1). */
export function anchorId(href: string): string {
  try {
    return decodeURIComponent(href.slice(1));
  } catch {
    return href.slice(1);
  }
}

export interface ClickHandlers {
  toggleTask(line: number): void;
  /** A block was double-clicked: its first line, the word under the pointer, and how many of that word the block draws before it. */
  openSource(line: number, word: string, nth: number): void;
  /** An entity in a schema's diagram was clicked. `line` is the note line of the sql block's fence the diagram sits under. */
  openEntity(name: string, line: number): void;
  openLink(href: string): void;
  openWikiLink(target: string, create: boolean): void;
}

/**
 * Routes clicks in `preview`. A task checkbox toggles its source line. An entity in a schema's
 * diagram is handed on with its block's line (M22.2). A wikilink to a note opens
 * it, and creates it when missing, while an embed of another file only opens it. A link to `#id`
 * scrolls the preview to that element. Any other link goes to native as it is written.
 */
export function routePreviewClicks(preview: HTMLElement, handlers: ClickHandlers): void {
  preview.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const box = target?.closest("input[type=checkbox]");
    if (box && preview.contains(box)) {
      event.preventDefault();
      const line = sourceLineOf(box, preview);
      if (line !== undefined) handlers.toggleTask(line);
      return;
    }
    const entity = target?.closest("[data-entity]");
    const diagram = entity?.closest(".schema-diagram");
    if (entity && diagram && preview.contains(diagram)) {
      // A schema's diagram follows its block's code, and the code carries the block's line.
      const code = diagram.previousElementSibling;
      const holder = code?.matches("[data-source-line]") ? code : code?.querySelector("[data-source-line]");
      const line = holder ? sourceLineOf(holder, preview) : undefined;
      if (line !== undefined) handlers.openEntity(entity.getAttribute("data-entity") ?? "", line);
      return;
    }
    const link = target?.closest("a");
    if (!link || !preview.contains(link)) return;
    event.preventDefault();
    const wikilink = link.getAttribute("data-target");
    if (link.classList.contains("wikilink") && wikilink !== null) {
      handlers.openWikiLink(wikilink, !link.classList.contains("embed"));
      return;
    }
    const href = link.getAttribute("href") ?? "";
    if (href.startsWith("#")) {
      const id = anchorId(href);
      const element = id === "" ? null : preview.querySelector(`[id="${CSS.escape(id)}"]`);
      element?.scrollIntoView({ block: "start" });
      return;
    }
    if (href !== "") handlers.openLink(href);
  });
  // A double-click on a block goes to its place in the source (M24.3). A link, a task's box and a diagram's entity keep their own clicks.
  preview.addEventListener("dblclick", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest("a, input, [data-entity]")) return;
    const block = target.closest("[data-source-line]");
    const line = block && preview.contains(block) ? sourceLineOf(block, preview) : undefined;
    if (!block || line === undefined) return;
    // By now the browser has selected the word under the pointer.
    const selection = window.getSelection();
    const picked = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : undefined;
    const word = selection?.toString().trim() ?? "";
    let nth = 0;
    if (picked && word !== "" && block.contains(picked.startContainer)) {
      const before = document.createRange();
      before.selectNodeContents(block);
      before.setEnd(picked.startContainer, picked.startOffset);
      nth = before.toString().split(word).length - 1;
    }
    handlers.openSource(line, word, nth);
  });
}

/**
 * Where the note writes a word that was double-clicked in the preview (M24.3). The block's own
 * lines are `line` up to `end`, both 0-based, and the word is the one with `nth` of its like
 * before it in the block as the preview draws it. The source can hold fewer, since the preview
 * draws text the source does not spell, and then the last one found is the nearest. A word the
 * lines do not hold gives the start of the block's first line.
 */
export function placeInSource(note: string, line: number, end: number | undefined, word: string, nth: number): number {
  const starts = [0];
  for (let at = note.indexOf("\n"); at >= 0; at = note.indexOf("\n", at + 1)) starts.push(at + 1);
  const from = starts[line] ?? note.length;
  const to = end === undefined ? note.length : (starts[end] ?? note.length);
  // No word is found where the search begins, which is the block's first line.
  let found = from;
  let seen = -1;
  for (let at = note.indexOf(word, from); at >= 0 && at + word.length <= to && seen < nth; at = note.indexOf(word, at + word.length)) {
    found = at;
    seen += 1;
  }
  return found;
}
