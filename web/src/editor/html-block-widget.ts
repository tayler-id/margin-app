import { type EditorState, type Extension, Facet, StateEffect, StateField, type Text } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { drawHTMLBlock, type FrameLook } from "../preview/html-blocks";
import { fencedBlocks } from "../schema/blocks";

/**
 * M38.3: each ```{=html} block's frame in the editor, under the block in both modes, as an image
 * draws under its line (D58). With hidden syntax on, the block's lines give way to the frame while
 * the caret is outside them. The frame stays live, so its buttons work, and Edit HTML puts the
 * caret on the first line of the block's HTML.
 */

let look: () => FrameLook = () => ({ font: "15px system-ui", color: "CanvasText", link: "LinkText", code: "13px ui-monospace", scheme: "light" });

/** Where the editor's frames take their look from, the preview's own type and colors. */
export function setEditorFrameLook(read: () => FrameLook): void {
  look = read;
}

/** Turned on with hidden syntax, so a block's lines hide while the caret is outside them. */
export const hideHTMLBlockLines = Facet.define<boolean, boolean>({ combine: (values) => values.some(Boolean) });

class FrameWidget extends WidgetType {
  constructor(
    private readonly source: string,
    private readonly first: number,
  ) {
    super();
  }

  override eq(other: FrameWidget): boolean {
    return other.source === this.source && other.first === this.first;
  }

  toDOM(view: EditorView): HTMLElement {
    const block = document.createElement("div");
    block.className = "html-block cm-html-block";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "cm-html-edit";
    edit.textContent = "</>";
    edit.title = "Edit HTML";
    edit.setAttribute("aria-label", "Edit HTML");
    edit.addEventListener("mousedown", (event) => {
      event.preventDefault();
      const at = Number(block.dataset.first);
      if (!Number.isFinite(at)) return;
      view.dispatch({ selection: { anchor: at }, scrollIntoView: true, userEvent: "select" });
      view.focus();
    });
    block.append(edit);
    this.fill(block);
    return block;
  }

  override updateDOM(dom: HTMLElement): boolean {
    this.fill(dom);
    return true;
  }

  private fill(block: HTMLElement): void {
    block.dataset.html = encodeURIComponent(this.source);
    block.dataset.first = String(this.first);
    drawHTMLBlock(block, look);
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

interface Block {
  /** The opening fence line's start, the HTML's first character, and the closing fence line's end. */
  start: number;
  first: number;
  end: number;
  source: string;
  /** Whether a closing fence ends the block. One that never closes runs to the note's end and never hides. */
  closed: boolean;
}

/** The opening fence's line: what stands before the fence, the fence, and its info string. */
const opening = /^((?: {0,3}>\s?)*\s*(?:[-+*]|\d+[.)])?\s*)(`{3,}|~{3,})(.*)$/;

/** A line of the block's HTML without the quote marks and list indent its fence stands in (M38.F2). */
function unquoted(line: string, quotes: number, indent: number): string {
  let rest = line;
  for (let level = 0; level < quotes; level += 1) {
    const mark = /^ {0,3}> ?/.exec(rest);
    if (!mark) break;
    rest = rest.slice(mark[0].length);
  }
  const spaces = /^ */.exec(rest)?.[0].length ?? 0;
  return rest.slice(Math.min(spaces, indent));
}

/**
 * Each block the preview draws, which markdown-it reads as a fence whose info string is `{=html}` and
 * nothing more, as written, and its HTML without a quote's marks or a list's indent. A block is closed
 * when the line its scan ends on is a closing fence, and only a closed one ever hides its lines.
 */
function blocksOf(doc: Text): Block[] {
  const text = doc.toString();
  return fencedBlocks(text, "{=html}").flatMap(({ from, to }) => {
    const fenceLine = doc.lineAt(Math.max(0, from - 1));
    const match = opening.exec(fenceLine.text);
    if (!match || match[3]?.trim() !== "{=html}") return [];
    const before = match[1] ?? "";
    const quotes = [...before].filter((character) => character === ">").length;
    const indent = before.length - (before.lastIndexOf(">") + 1);
    const lines = text.slice(from, to).split("\n");
    const source = lines.map((line) => unquoted(line, quotes, indent)).join("\n");
    const last = to < text.length ? doc.lineAt(to) : undefined;
    const closed = last !== undefined && /^(?:`{3,}|~{3,})\s*$/.test(unquoted(last.text, quotes, indent).trim());
    return [{ start: fenceLine.from, first: from, end: closed ? last.to : doc.lineAt(Math.min(to, text.length)).to, source, closed }];
  });
}

function decorate(state: EditorState, blocks: readonly Block[]): DecorationSet {
  const hide = state.facet(hideHTMLBlockLines);
  const caret = state.selection.main.head;
  return Decoration.set(
    blocks.map((block) => {
      const widget = new FrameWidget(block.source, block.first);
      if (hide && block.closed && (caret < block.start || caret > block.end)) return Decoration.replace({ widget, block: true }).range(block.start, block.end);
      return Decoration.widget({ widget, block: true, side: 1 }).range(block.end);
    }),
    true,
  );
}

interface Frames {
  blocks: Block[];
  decorations: DecorationSet;
  /** Which blocks the caret was in when the decorations were made, so a caret that moves within them changes nothing. */
  inside: string;
}

const insideOf = (state: EditorState, blocks: readonly Block[]): string => {
  const caret = state.selection.main.head;
  return blocks.map((block) => (caret >= block.start && caret <= block.end ? "1" : "0")).join("");
};

function framesOf(state: EditorState, blocks = blocksOf(state.doc)): Frames {
  return { blocks, decorations: decorate(state, blocks), inside: insideOf(state, blocks) };
}

const refresh = StateEffect.define<null>();

const framesField = StateField.define<Frames>({
  create: (state) => framesOf(state),
  update(value, transaction) {
    if (transaction.effects.some((effect) => effect.is(refresh)) || transaction.reconfigured) return framesOf(transaction.state);
    let { blocks } = value;
    if (transaction.docChanged) {
      // Until the note is read again after typing stops, each block keeps its place through the edit.
      blocks = blocks.map((block) => ({ ...block, start: transaction.changes.mapPos(block.start, -1), first: transaction.changes.mapPos(block.first, -1), end: transaction.changes.mapPos(block.end, 1) }));
    }
    const inside = insideOf(transaction.state, blocks);
    if (inside !== value.inside && transaction.state.facet(hideHTMLBlockLines)) return { blocks, decorations: decorate(transaction.state, blocks), inside };
    if (!transaction.docChanged) return value;
    return { blocks, decorations: value.decorations.map(transaction.changes), inside };
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});

/** Reads the note's blocks again 300 ms after typing stops, so a keystroke never waits on a scan of the note. */
const refresher = ViewPlugin.fromClass(
  class {
    private timer = 0;

    update(update: ViewUpdate): void {
      if (!update.docChanged) return;
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => update.view.dispatch({ effects: refresh.of(null) }), 300);
    }

    destroy(): void {
      clearTimeout(this.timer);
    }
  },
);

export const htmlBlockFrames: Extension = [framesField, refresher];
