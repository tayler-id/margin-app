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
 * Esc gives the drag up. Move block up and down are the same move from the keyboard.
 */
class DragHandle implements PluginValue {
  private readonly handle = document.createElement("div");
  private readonly line = document.createElement("div");
  /** The block the handle stands beside. */
  private over: Siblings | undefined;
  /** The block being dragged, and the gap among its siblings the pointer is nearest. */
  private drag: { siblings: Siblings; gap: number } | undefined;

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

  private readonly dropped = (): void => {
    const drag = this.drag;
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

  private readonly stop = (): void => {
    this.drag = undefined;
    this.line.hidden = true;
    this.view.dom.classList.remove("cm-dragging");
    this.hide();
  };

  private readonly escaped = (event: KeyboardEvent): void => {
    if (!this.drag || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    this.stop();
  };

  update(update: ViewUpdate): void {
    // The spans are places in the note as it was, so an edit ends a drag and takes the handle away.
    if (update.docChanged) this.stop();
  }

  destroy(): void {
    // A new note makes a new handle, and the old one's ears must go with it.
    this.view.dom.removeEventListener("mousemove", this.moved);
    this.view.dom.removeEventListener("mouseleave", this.left);
    window.removeEventListener("keydown", this.escaped, true);
    this.handle.remove();
    this.line.remove();
  }
}

export const dragHandle = ViewPlugin.fromClass(DragHandle);
