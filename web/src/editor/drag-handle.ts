import { EditorSelection } from "@codemirror/state";
import { type EditorView, type PluginValue, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { moveTo, siblingsAt, type Siblings } from "./sections";

/** How far left of the text the handle stands, and how tall it is. */
const reach = 22;
const tall = 20;

/**
 * A handle beside the block under the pointer (M24.61). Dragging it shows a line where the block
 * will land among its siblings, and letting go moves it there as one undo step. The blocks are
 * the ones Move block moves: the note's own blocks, a list's items, and for a heading its section.
 * Esc gives the drag up. Move block up and down are the same move from the keyboard. A click on the
 * handle that does not drag opens Move Up and Move Down, so a block moves with one pointer and no
 * drag, as WCAG 2.2's 2.5.7 asks (M24.361).
 */
class DragHandle implements PluginValue {
  private readonly handle = document.createElement("div");
  private readonly line = document.createElement("div");
  /** The block the handle stands beside. */
  private over: Siblings | undefined;
  /** The block being dragged, and the gap among its siblings the pointer is nearest. */
  private drag: { siblings: Siblings; gap: number } | undefined;
  /** Where the press began, so one that hardly moves is a click. */
  private start: { x: number; y: number } | undefined;
  /** Move Up and Move Down, while a click has them open. */
  private menu: HTMLElement | undefined;

  constructor(private readonly view: EditorView) {
    this.handle.className = "cm-drag-handle";
    this.handle.textContent = "⠿";
    this.handle.title = "Drag to move";
    this.handle.setAttribute("aria-hidden", "true");
    this.handle.hidden = true;
    this.line.className = "cm-drop-line";
    this.line.hidden = true;
    view.dom.append(this.handle, this.line);
    view.dom.addEventListener("mousemove", this.moved);
    view.dom.addEventListener("mouseleave", this.left);
    this.handle.addEventListener("pointerdown", this.pressed);
    this.handle.addEventListener("pointermove", this.dragged);
    this.handle.addEventListener("pointerup", this.dropped);
    this.handle.addEventListener("pointercancel", this.stop);
    window.addEventListener("keydown", this.escaped, true);
    window.addEventListener("pointerdown", this.outside, true);
  }

  /** Where a sibling's first line begins and its last line that holds anything ends, down the window. */
  private edges({ from, to }: { from: number; to: number }): { top: number; bottom: number } {
    const { state, documentTop } = this.view;
    const last = from + state.sliceDoc(from, to).trimEnd().length;
    return { top: documentTop + this.view.lineBlockAt(from).top, bottom: documentTop + this.view.lineBlockAt(last).bottom };
  }

  private readonly moved = (event: MouseEvent): void => {
    if (this.drag || this.view.state.readOnly) return;
    // The line at the pointer's height, whatever is beside the pointer. A wrapped line's last row ends short, and a place found by both coordinates would fall off its end into the next line.
    const found = siblingsAt(this.view.state, this.view.lineBlockAtHeight(event.clientY - this.view.documentTop).from);
    const span = found?.spans[found.index];
    if (!found || !span) return this.hide();
    const frame = this.view.dom.getBoundingClientRect();
    // Beside the first line the block draws, which is less than the block when its text wraps, and left of where the text begins.
    const first = this.view.coordsAtPos(span.from);
    if (!first) return this.hide();
    this.over = found;
    this.handle.style.left = `${first.left - reach - frame.left}px`;
    this.handle.style.top = `${first.top + (first.bottom - first.top - tall) / 2 - frame.top}px`;
    this.handle.hidden = false;
  };

  private readonly left = (): void => {
    if (!this.drag) this.hide();
  };

  private hide(): void {
    this.over = undefined;
    this.handle.hidden = true;
  }

  private readonly pressed = (event: PointerEvent): void => {
    if (event.button !== 0 || !this.over) return;
    event.preventDefault();
    this.drag = { siblings: this.over, gap: this.over.index };
    this.start = { x: event.clientX, y: event.clientY };
    this.handle.setPointerCapture(event.pointerId);
    this.view.dom.classList.add("cm-dragging");
  };

  private readonly dragged = (event: PointerEvent): void => {
    if (!this.drag) return;
    const { siblings } = this.drag;
    const edges = siblings.spans.map((span) => this.edges(span));
    // The gap the pointer is nearest: below every sibling whose middle is above it.
    const gap = edges.filter(({ top, bottom }) => (top + bottom) / 2 < event.clientY).length;
    this.drag.gap = gap;
    // On either side of itself the block stays where it stands, so no line shows.
    if (gap === siblings.index || gap === siblings.index + 1) {
      this.line.hidden = true;
      return;
    }
    const above = edges[gap - 1];
    const below = edges[gap];
    const at = above && below ? (above.bottom + below.top) / 2 : below ? below.top - 3 : (above?.bottom ?? 0) + 3;
    const frame = this.view.dom.getBoundingClientRect();
    const content = this.view.contentDOM.getBoundingClientRect();
    const start = this.view.coordsAtPos(siblings.spans[siblings.index]?.from ?? 0)?.left ?? content.left;
    this.line.style.top = `${at - 1 - frame.top}px`;
    this.line.style.left = `${start - frame.left}px`;
    this.line.style.width = `${Math.max(content.right - start - 16, 40)}px`;
    this.line.hidden = false;
  };

  private readonly dropped = (event: PointerEvent): void => {
    const drag = this.drag;
    const start = this.start;
    // A press that hardly moved is a click, which opens the menu beside the handle.
    if (drag && start && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 4) {
      const at = { left: this.handle.style.left, top: this.handle.style.top };
      this.stop();
      this.open(drag.siblings, at);
      return;
    }
    this.stop();
    const moved = drag?.siblings.spans[drag.siblings.index];
    if (!drag || !moved) return;
    // The caret goes to the block that moved, so the keyboard carries on with it.
    const from = this.view.state.update({ selection: EditorSelection.cursor(moved.from) }).state;
    const spec = moveTo(from, drag.siblings, drag.gap, "move.drop");
    if (!spec) return;
    this.view.dispatch(spec);
    this.view.focus();
  };

  /** Move Up and Move Down for the block, under where the handle stood, with the first enabled one focused. */
  private open(siblings: Siblings, at: { left: string; top: string }): void {
    this.close();
    const menu = document.createElement("div");
    menu.className = "cm-move-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Move block");
    // Under the handle, so the block's first line stays in sight.
    menu.style.left = at.left;
    menu.style.top = `calc(${at.top} + ${tall + 2}px)`;
    const last = siblings.spans.length - 1;
    menu.append(this.item("Move Up", siblings, siblings.index - 1, siblings.index === 0), this.item("Move Down", siblings, siblings.index + 2, siblings.index === last));
    this.view.dom.append(menu);
    this.menu = menu;
    menu.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }

  private item(label: string, siblings: Siblings, gap: number, off: boolean): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "menuitem");
    button.textContent = label;
    button.disabled = off;
    button.addEventListener("click", () => {
      this.close();
      const moved = siblings.spans[siblings.index];
      if (!moved) return;
      const from = this.view.state.update({ selection: EditorSelection.cursor(moved.from) }).state;
      const spec = moveTo(from, siblings, gap, "move.menu");
      if (spec) this.view.dispatch(spec);
      this.view.focus();
    });
    return button;
  }

  private close(): void {
    this.menu?.remove();
    this.menu = undefined;
  }

  private readonly outside = (event: PointerEvent): void => {
    if (this.menu && !this.menu.contains(event.target as Node)) this.close();
  };

  private readonly stop = (): void => {
    this.drag = undefined;
    this.start = undefined;
    this.line.hidden = true;
    this.view.dom.classList.remove("cm-dragging");
    this.hide();
  };

  private readonly escaped = (event: KeyboardEvent): void => {
    if (this.menu && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      this.view.focus();
      return;
    }
    if (!this.drag || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    this.stop();
  };

  update(update: ViewUpdate): void {
    // The spans are places in the note as it was, so an edit ends a drag and takes the handle away.
    if (update.docChanged) {
      this.stop();
      this.close();
    }
  }

  destroy(): void {
    // A new note makes a new handle, and the old one's ears must go with it.
    this.view.dom.removeEventListener("mousemove", this.moved);
    this.view.dom.removeEventListener("mouseleave", this.left);
    window.removeEventListener("keydown", this.escaped, true);
    window.removeEventListener("pointerdown", this.outside, true);
    this.close();
    this.handle.remove();
    this.line.remove();
  }
}

export const dragHandle = ViewPlugin.fromClass(DragHandle);
