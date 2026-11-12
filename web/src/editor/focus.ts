import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Extension, RangeSetBuilder } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

interface Block {
  readonly from: number;
  readonly to: number;
}

/**
 * What Focus Mode leaves lit (M17.1): the caret's block, or with a selection every block from the
 * one at its start to the one at its end (M17.F3). Whole lines, as offsets.
 */
export function focusedBlock(state: EditorState): Block {
  const { head, anchor } = state.selection.main;
  const at = blockAt(state, head);
  if (anchor === head) return at;
  const other = blockAt(state, anchor);
  return { from: Math.min(at.from, other.from), to: Math.max(at.to, other.to) };
}

/**
 * The block on the line that holds `pos`: the top-level block there, such as a paragraph, a heading,
 * a code block or a table, and inside a list or a quote the innermost one, which is a list item with
 * what it holds or a quote's own paragraph. A line with no block on it, between two blocks or a bare
 * `>` in a quote, is its own block. The line picks the block, so a caret at an item's first or last
 * character is still in that item and not in the list around it.
 */
function blockAt(state: EditorState, pos: number): Block {
  const line = state.doc.lineAt(pos);
  let block = blockOn(syntaxTree(state).topNode, line);
  while (block !== null) {
    const inner = insideOf(block, line);
    if (inner === undefined) break;
    block = inner;
  }
  return block === null ? { from: line.from, to: line.to } : { from: state.doc.lineAt(block.from).from, to: state.doc.lineAt(block.to).to };
}

const lists: ReadonlySet<string> = new Set(["BulletList", "OrderedList"]);

/**
 * The block inside `block` on `line`. Null when `block` holds blocks and none is on the line,
 * and undefined when `block` is as far in as Focus Mode goes.
 */
function insideOf(block: SyntaxNode, line: Block): SyntaxNode | null | undefined {
  if (lists.has(block.name) || block.name === "Blockquote") return blockOn(block, line);
  if (block.name !== "ListItem") return undefined;
  // An item is lit with what it holds, unless the line is in a list nested in it.
  const nested = blockOn(block, line);
  return nested !== null && lists.has(nested.name) ? nested : undefined;
}

/** The first child of `node` on `line` that is a block, which a quote's `>` is not. */
function blockOn(node: SyntaxNode, line: Block): SyntaxNode | null {
  for (let child = node.childAfter(line.from - 1); child !== null && child.from <= line.to; child = child.nextSibling) {
    if (child.name !== "QuoteMark") return child;
  }
  return null;
}

const unfocused = Decoration.line({ class: "cm-unfocused" });

function dimmed(view: EditorView, block: Block): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const range of view.visibleRanges) {
    for (let pos = range.from; pos <= range.to; ) {
      const line = view.state.doc.lineAt(pos);
      if (line.to < block.from || line.from > block.to) builder.add(line.from, line.from, unfocused);
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

/**
 * Focus Mode (M17.1): every line in view outside the caret's block takes the class `cm-unfocused`.
 * The lines keep their place and size, so the text does not move when the caret does.
 */
export const focusMode: Extension = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = dimmed(view, focusedBlock(view.state));
    }

    // Every update, since the caret, the text, the lines in view and the parsed tree each change
    // what is dimmed, and the work is one pass over the lines in view.
    update(update: ViewUpdate) {
      this.decorations = dimmed(update.view, focusedBlock(update.state));
    }
  },
  { decorations: (plugin) => plugin.decorations },
);
