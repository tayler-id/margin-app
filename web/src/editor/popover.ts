import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { type Command, type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { openAIMenu } from "../ai/run";
import { aiEnabled, keyLabel } from "../commands/registry";
import { setHeading, toggleFence, toggleInline, toggleLink, toggleList } from "./format";
import { notProse } from "./slash";
import { inside } from "./wikilinks";
import { type BlockKind, blockAt, blockTitles, menuKinds, setBlock } from "./block-menu";
import { marksEverywhere } from "./without-marks";

export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface Format {
  node: string;
  name: string;
  /** The button's class, cm-popover- and this. */
  className: string;
  readonly keys: string;
  glyph: string;
  run: Command;
}

const linkGlyph =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M6.5 9.5l3-3"/><path d="M7 4.5l1-1a3 3 0 0 1 4.5 4.5l-1 1"/><path d="M9 11.5l-1 1a3 3 0 0 1-4.5-4.5l1-1"/></svg>';

const format = (command: string, row: Omit<Format, "keys">): Format => ({
  ...row,
  get keys() {
    return keyLabel(command) ?? "";
  },
});

const headingButtons = Object.fromEntries(
  [1, 2, 3, 4, 5, 6].map((level) => [`editor.heading${level}`, format(`editor.heading${level}`, { node: `ATXHeading${level}`, name: `Heading ${level}`, className: `heading${level}`, glyph: `H${level}`, run: setHeading(level) })]),
);

/** Every button Settings' Format Bar can show (M24.601), by command id. A button's node is the syntax that shows it pressed. */
const buttons: Readonly<Record<string, Format>> = {
  "editor.bold": format("editor.bold", { node: "StrongEmphasis", name: "Bold", className: "bold", glyph: "B", run: toggleInline("**") }),
  "editor.italic": format("editor.italic", { node: "Emphasis", name: "Italic", className: "italic", glyph: "I", run: toggleInline("*") }),
  "editor.strikethrough": format("editor.strikethrough", { node: "Strikethrough", name: "Strikethrough", className: "strikethrough", glyph: "S", run: toggleInline("~~") }),
  "editor.inlineCode": format("editor.inlineCode", { node: "InlineCode", name: "Code", className: "code", glyph: "&lt;/&gt;", run: toggleInline("`") }),
  "editor.link": format("editor.link", { node: "Link", name: "Link", className: "link", glyph: linkGlyph, run: toggleLink }),
  ...headingButtons,
  "editor.paragraph": format("editor.paragraph", { node: "Paragraph", name: "Paragraph", className: "paragraph", glyph: "¶", run: setHeading(0) }),
  "editor.bulletList": format("editor.bulletList", { node: "BulletList", name: "Bullet list", className: "bullets", glyph: "•", run: toggleList("bullet") }),
  "editor.numberedList": format("editor.numberedList", { node: "OrderedList", name: "Numbered list", className: "numbers", glyph: "1.", run: toggleList("ordered") }),
  "editor.taskItem": format("editor.taskItem", { node: "Task", name: "Task item", className: "task", glyph: "☐", run: toggleList("task") }),
  "editor.fence": format("editor.fence", { node: "FencedCode", name: "Fenced code block", className: "fence", glyph: "{ }", run: toggleFence }),
};

/** The bar before native says otherwise, as it was before M24.601. */
export const defaultBar: readonly string[] = ["editor.bold", "editor.italic", "editor.strikethrough", "editor.inlineCode", "editor.link"];

/** The buttons for the ids native sends, in their order, leaving out an id the page does not have. */
export function barFormats(ids: readonly string[]): readonly Format[] {
  return ids.flatMap((id) => buttons[id] ?? []);
}

let bar = barFormats(defaultBar);

const gap = 8;
const tipDelay = 400;

/** The syntax nodes that hold all of the selection, so a button can show its format is on. */
export function chosenFormats(state: EditorState): ReadonlySet<string> {
  const { from, to } = state.selection.main;
  const found = new Set<string>();
  for (let node: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(state).resolveInner(from, 1); node; node = node.parent) {
    if (node.from <= from && node.to >= to) found.add(node.name);
  }
  return found;
}

/** Whether code, math or front matter lies anywhere in `from` to `to`, which Bold would write marks through (M12b-P2-4). */
function holdsCode(state: EditorState, from: number, to: number): boolean {
  let found = false;
  syntaxTree(state).iterate({
    from,
    to,
    enter: (node) => {
      if (found) return false;
      if (notProse.has(node.name) && node.from < to && node.to > from) found = true;
      return !found;
    },
  });
  return found;
}

/** Where the popover goes: above the selection's first row, or below its last when there is no room. */
export function popoverPlace(first: Box, last: Box, size: { width: number; height: number }, frame: Box): { top: number; left: number } {
  const above = first.top - gap - size.height;
  const center = (first.left + first.right) / 2 - size.width / 2;
  return {
    top: above < frame.top ? last.bottom + gap : above,
    left: Math.min(Math.max(center, frame.left + gap), frame.right - gap - size.width),
  };
}

class Popover {
  private readonly dom = document.createElement("div");
  private readonly tip = document.createElement("div");
  private buttons: { format: Format; button: HTMLButtonElement }[] = [];
  private open = false;
  private shownAt = 0;
  private readonly ai = document.createElement("button");
  /** The block menu, with Edit Without Marks on (M33.4). */
  private readonly block = document.createElement("select");
  /** Set while the mouse is down in the text, so only a mouse selection shows the popover. */
  private armed = false;
  private tipTimer: ReturnType<typeof setTimeout> | undefined;

  private readonly mouseUp = () => {
    if (!this.armed) return;
    this.armed = false;
    // The selection settles after this event, once CodeMirror has handled it.
    setTimeout(() => this.show(), 0);
  };

  /** WebKit also sends scroll events that moved nothing, one of them just after a first click. */
  private readonly scrolled = () => {
    if (this.view.scrollDOM.scrollTop !== this.shownAt) this.hide();
  };

  constructor(private readonly view: EditorView) {
    this.dom.className = "cm-popover";
    this.dom.hidden = true;
    this.dom.setAttribute("role", "toolbar");
    this.dom.setAttribute("aria-label", "Format");
    this.tip.className = "cm-popover-tip";
    this.tip.hidden = true;
    this.ai.type = "button";
    this.ai.className = "cm-popover-ai";
    this.ai.textContent = "AI";
    this.ai.setAttribute("aria-label", "AI");
    this.ai.addEventListener("mousedown", (event) => event.preventDefault());
    this.ai.addEventListener("click", () => openAIMenu(view));
    this.block.className = "cm-popover-block";
    this.block.setAttribute("aria-label", "Block");
    this.block.hidden = true;
    this.block.addEventListener("change", () => {
      setBlock(view, this.block.value as BlockKind);
      view.focus();
    });
    this.draw();
    view.dom.append(this.dom);
    view.dom.ownerDocument.addEventListener("mouseup", this.mouseUp);
    view.scrollDOM.addEventListener("scroll", this.scrolled);
  }

  /** Puts the bar's buttons in, before the AI button. */
  draw() {
    this.hideTip();
    this.buttons = bar.map((format) => ({ format, button: this.button(format) }));
    this.dom.replaceChildren(this.block, ...this.buttons.map(({ button }) => button), this.ai, this.tip);
  }

  private button(format: Format): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `cm-popover-${format.className}`;
    button.innerHTML = format.glyph;
    button.setAttribute("aria-label", format.name);
    // Keeps the selection and the editor's focus through the click.
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      this.hideTip();
      format.run(this.view);
    });
    button.addEventListener("mouseenter", () => {
      this.tipTimer = setTimeout(() => this.showTip(format, button), tipDelay);
    });
    button.addEventListener("mouseleave", () => this.hideTip());
    return button;
  }

  private showTip(format: Format, button: HTMLButtonElement) {
    this.tip.replaceChildren(format.name);
    for (const key of format.keys) {
      const cap = document.createElement("span");
      cap.className = "keycap";
      cap.textContent = key;
      this.tip.append(cap);
    }
    this.tip.hidden = false;
    this.tip.style.left = `${button.offsetLeft}px`;
  }

  private hideTip() {
    clearTimeout(this.tipTimer);
    this.tip.hidden = true;
  }

  arm() {
    this.armed = true;
    this.hide();
  }

  private show() {
    const { state } = this.view;
    const { main } = state.selection;
    if (main.empty || state.readOnly || inside(state, main.from, notProse) || inside(state, main.to, notProse) || holdsCode(state, main.from, main.to)) return;
    this.open = true;
    this.ai.hidden = !aiEnabled();
    this.showBlock(state, main.head);
    this.shownAt = this.view.scrollDOM.scrollTop;
    this.dom.hidden = false;
    this.refresh();
  }

  /** Reports whether it was open, so Esc can stop there. */
  hide(): boolean {
    if (!this.open) return false;
    this.open = false;
    this.dom.hidden = true;
    this.hideTip();
    return true;
  }

  /** The block menu names the caret's block, with Edit Without Marks on, and is hidden with it off. */
  private showBlock(state: EditorState, head: number) {
    this.block.hidden = !state.facet(marksEverywhere);
    if (this.block.hidden) return;
    const current = blockAt(state, head);
    this.block.replaceChildren(
      ...menuKinds(current).map((kind) => {
        const option = document.createElement("option");
        option.value = kind;
        option.textContent = blockTitles[kind];
        return option;
      }),
    );
    this.block.value = current;
  }

  /** With Edit Without Marks on, a selection made by the keys opens the popover too, but Select All does not (M33.4). */
  private selectedByKeys(update: ViewUpdate): boolean {
    const { main } = update.state.selection;
    if (!update.selectionSet || main.empty || !update.state.facet(marksEverywhere)) return false;
    if (main.from === 0 && main.to === update.state.doc.length) return false;
    return update.transactions.some((transaction) => transaction.isUserEvent("select") && !transaction.isUserEvent("select.pointer"));
  }

  update(update: ViewUpdate) {
    if (!this.open) {
      if (this.selectedByKeys(update)) setTimeout(() => this.show(), 0);
      return;
    }
    // The block menu takes focus while it is open, and the popover stays for it.
    const left = update.focusChanged && !update.view.hasFocus && !this.dom.contains(this.dom.ownerDocument.activeElement);
    if (update.state.selection.main.empty || left) this.hide();
    else {
      if (update.docChanged) this.showBlock(update.state, update.state.selection.main.head);
      this.refresh();
    }
  }

  /** Runs on every update, since hidden syntax moves the text once a click has settled. */
  private refresh() {
    const chosen = chosenFormats(this.view.state);
    for (const { format, button } of this.buttons) button.setAttribute("aria-pressed", String(chosen.has(format.node)));
    this.view.requestMeasure({
      key: this,
      read: (view) => {
        const { from, to } = view.state.selection.main;
        const start = view.coordsAtPos(from, 1);
        const end = view.coordsAtPos(to, -1);
        if (!start || !end) return null;
        const frame = view.scrollDOM.getBoundingClientRect();
        const first = { ...start, right: start.top === end.top ? end.right : frame.right };
        return { place: popoverPlace(first, end, { width: this.dom.offsetWidth, height: this.dom.offsetHeight }, frame), editor: view.dom.getBoundingClientRect() };
      },
      write: (measured) => {
        if (!measured) return;
        // .cm-editor is a size container, so it is what positions this element.
        this.dom.style.top = `${measured.place.top - measured.editor.top}px`;
        this.dom.style.left = `${measured.place.left - measured.editor.left}px`;
      },
    });
  }

  destroy() {
    this.hideTip();
    this.dom.remove();
    this.view.dom.ownerDocument.removeEventListener("mouseup", this.mouseUp);
    this.view.scrollDOM.removeEventListener("scroll", this.scrolled);
  }
}

/** The format buttons over a mouse selection, SPEC "Editor typography" U18. */
export const selectionPopover = ViewPlugin.fromClass(Popover, {
  eventHandlers: {
    mousedown() {
      this.arm();
      return false;
    },
    keydown() {
      this.hide();
      return false;
    },
  },
});

export const closePopover = (view: EditorView) => view.plugin(selectionPopover)?.hide() ?? false;

/** Settings' Format Bar, as native sends it (M24.601). */
export function setFormatBar(view: EditorView, ids: readonly string[]): void {
  bar = barFormats(ids);
  view.plugin(selectionPopover)?.draw();
}
