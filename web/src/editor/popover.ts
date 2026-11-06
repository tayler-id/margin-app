import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { type Command, type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { openAIMenu } from "../ai/run";
import { aiEnabled, keyLabel } from "../commands/registry";
import { toggleInline, toggleLink } from "./format";
import { notProse } from "./slash";
import { inside } from "./wikilinks";

export interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface Format {
  node: string;
  name: string;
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

export const formats: readonly Format[] = [
  format("editor.bold", { node: "StrongEmphasis", name: "Bold", glyph: "B", run: toggleInline("**") }),
  format("editor.italic", { node: "Emphasis", name: "Italic", glyph: "I", run: toggleInline("*") }),
  format("editor.strikethrough", { node: "Strikethrough", name: "Strikethrough", glyph: "S", run: toggleInline("~~") }),
  format("editor.inlineCode", { node: "InlineCode", name: "Code", glyph: "&lt;/&gt;", run: toggleInline("`") }),
  format("editor.link", { node: "Link", name: "Link", glyph: linkGlyph, run: toggleLink }),
];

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
  private readonly buttons: { format: Format; button: HTMLButtonElement }[];
  private open = false;
  private shownAt = 0;
  private readonly ai = document.createElement("button");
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
    this.buttons = formats.map((format) => ({ format, button: this.button(format) }));
    this.ai.type = "button";
    this.ai.className = "cm-popover-ai";
    this.ai.textContent = "AI";
    this.ai.setAttribute("aria-label", "AI");
    this.ai.addEventListener("mousedown", (event) => event.preventDefault());
    this.ai.addEventListener("click", () => openAIMenu(view));
    this.dom.append(...this.buttons.map(({ button }) => button), this.ai, this.tip);
    view.dom.append(this.dom);
    view.dom.ownerDocument.addEventListener("mouseup", this.mouseUp);
    view.scrollDOM.addEventListener("scroll", this.scrolled);
  }

  private button(format: Format): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `cm-popover-${format.name.toLowerCase()}`;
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
    if (main.empty || state.readOnly || inside(state, main.from, notProse) || inside(state, main.to, notProse)) return;
    this.open = true;
    this.ai.hidden = !aiEnabled();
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

  update(update: ViewUpdate) {
    if (!this.open) return;
    if (update.state.selection.main.empty || (update.focusChanged && !update.view.hasFocus)) this.hide();
    else this.refresh();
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
