import type { EditorView } from "@codemirror/view";
import { blockLine, isBlockMark } from "./blocks";

// Split mode keeps the editor and the preview on the same source line. Each preview element
// with `data-source-line` is an anchor, and positions between anchors are interpolated by line.

/** A 0-based source line and the offset of its element from the top of the preview's content. */
export interface Anchor {
  line: number;
  top: number;
}

/** The anchors under `root`, in document order, with lines and offsets both rising. */
export function previewAnchors(root: HTMLElement): Anchor[] {
  const anchors: Anchor[] = [];
  const origin = root.getBoundingClientRect().top - root.scrollTop;
  let base: number | undefined;
  for (const node of root.childNodes) {
    if (isBlockMark(node)) {
      base = blockLine(node);
      continue;
    }
    if (base === undefined || !(node instanceof HTMLElement)) continue;
    const elements = [...(node.hasAttribute("data-source-line") ? [node] : []), ...node.querySelectorAll<HTMLElement>("[data-source-line]")];
    for (const element of elements) {
      const rect = element.getBoundingClientRect();
      if (rect.height === 0) continue;
      const anchor = { line: base + Number(element.getAttribute("data-source-line")), top: rect.top - origin };
      const last = anchors.at(-1);
      if (!Number.isFinite(anchor.line) || (last && (anchor.line <= last.line || anchor.top <= last.top))) continue;
      anchors.push(anchor);
    }
  }
  return anchors;
}

/** The last index whose `key` is at most `value`, or -1. */
function lastAtMost(anchors: readonly Anchor[], key: "line" | "top", value: number): number {
  let low = 0;
  let high = anchors.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if ((anchors[middle]?.[key] ?? Infinity) <= value) {
      found = middle;
      low = middle + 1;
    } else high = middle - 1;
  }
  return found;
}

function between(anchors: readonly Anchor[], from: "line" | "top", to: "line" | "top", value: number): number | undefined {
  const first = anchors[0];
  if (!first) return undefined;
  const index = lastAtMost(anchors, from, value);
  const a = anchors[index];
  const b = anchors[index + 1];
  if (!a) return first[to];
  if (!b) return a[to];
  return a[to] + ((b[to] - a[to]) * (value - a[from])) / (b[from] - a[from]);
}

/** The source line, with a fraction, at `offset` from the top of the preview's content. */
export function lineAt(anchors: readonly Anchor[], offset: number): number | undefined {
  return between(anchors, "top", "line", offset);
}

/** The offset from the top of the preview's content where source line `line` sits. */
export function offsetAt(anchors: readonly Anchor[], line: number): number | undefined {
  return between(anchors, "line", "top", line);
}

/** The 0-based source line, with a fraction, at the top edge of the editor. */
export function editorLine(view: EditorView): number {
  const height = Math.max(0, view.scrollDOM.scrollTop - view.documentPadding.top);
  const block = view.lineBlockAtHeight(height);
  const fraction = block.height > 0 ? Math.min(1, Math.max(0, (height - block.top) / block.height)) : 0;
  return view.state.doc.lineAt(block.from).number - 1 + fraction;
}

/** Scrolls the editor so source line `line` sits at its top edge. */
export function scrollEditorTo(view: EditorView, line: number): void {
  const { doc } = view.state;
  const whole = Math.min(doc.lines - 1, Math.max(0, Math.floor(line)));
  const block = view.lineBlockAt(doc.line(whole + 1).from);
  view.scrollDOM.scrollTop = block.top + (line - whole) * block.height + view.documentPadding.top;
}

/** For how many frames after this class scrolled the editor a scroll event on it is not the user's. */
const settleFrames = 4;

/**
 * Follows a scroll on either side with the other while `active` says split mode is on. A scroll
 * this class makes on the preview is recorded by its offset, so its own event does not follow
 * back. The editor's offset cannot tell: CodeMirror moves its own scroll position once it measures
 * lines it had estimated, in the same event as this class's scroll, so the event arrives at
 * another offset. So after this class scrolls the editor, the editor is settling for four frames,
 * and a scroll event on it meanwhile is not the user's. Frames are counted and not milliseconds. A wait of 200 ms stood here before, and on a busy Mac one frame
 * outlasted it, so the editor's correction read as the user's scroll and pushed the preview back,
 * 3000 to 3022 in the test that found it (M24.F46). No frame is asked for once the count is
 * done. Anchors are measured on the first scroll after the preview changes.
 */
export class ScrollSync {
  private anchors: Anchor[] | undefined;
  /** Where this class last put the preview, until the preview's event for it has come. */
  private landed = Number.NaN;
  private settling = 0;
  private counting = false;
  private alignPending = false;

  constructor(
    private readonly view: EditorView,
    private readonly preview: HTMLElement,
    private readonly active: () => boolean,
  ) {
    view.scrollDOM.addEventListener("scroll", () => this.fromEditor(), { passive: true });
    preview.addEventListener("scroll", () => this.fromPreview(), { passive: true });
    new ResizeObserver(() => (this.anchors = undefined)).observe(preview);
  }

  /** The preview changed, so its anchors moved. With `align`, the preview also follows the editor once. */
  rendered(): void {
    this.anchors = undefined;
    if (!this.alignPending) return;
    this.alignPending = false;
    if (this.active()) this.previewToEditor();
  }

  /** Lines the preview up with the editor after its next render, as when a note opens or split mode starts. */
  alignAfterRender(): void {
    this.alignPending = true;
  }

  /** Whether a scroll event on the preview is one this class made, which it then forgets. */
  private own(top: number): boolean {
    const own = Math.abs(top - this.landed) < 1;
    this.landed = Number.NaN;
    return own;
  }

  /** Starts the editor settling, and counts its frames down. */
  private settle(): void {
    this.settling = settleFrames;
    if (this.counting) return;
    this.counting = true;
    const frame = () => {
      this.settling -= 1;
      if (this.settling > 0) requestAnimationFrame(frame);
      else this.counting = false;
    };
    requestAnimationFrame(frame);
  }

  private previewToEditor(): void {
    this.anchors ??= previewAnchors(this.preview);
    const offset = offsetAt(this.anchors, editorLine(this.view));
    if (offset === undefined) return;
    this.preview.scrollTop = offset;
    this.landed = this.preview.scrollTop;
  }

  private fromEditor(): void {
    if (this.settling > 0 || !this.active()) return;
    this.previewToEditor();
  }

  private fromPreview(): void {
    if (this.own(this.preview.scrollTop) || !this.active()) return;
    this.anchors ??= previewAnchors(this.preview);
    const line = lineAt(this.anchors, this.preview.scrollTop);
    if (line === undefined) return;
    scrollEditorTo(this.view, line);
    this.settle();
  }
}
