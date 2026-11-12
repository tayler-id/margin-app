import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Extension, RangeSetBuilder } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

interface Block {
  readonly from: number;
  readonly to: number;
}

/**
 * The block the caret is in, which Focus Mode leaves lit (M17.1): the innermost list item with what
 * it holds, else the top-level block, such as a paragraph, a heading, a code block, a quote or a
 * table, else the caret's own line when it sits between blocks. Whole lines, as offsets.
 */
export function focusedBlock(state: EditorState): Block {
  // The caret's line picks the block, so a caret at an item's first or last character is still in
  // that item and not in the list around it.
  const line = state.doc.lineAt(state.selection.main.head);
  let block = childOn(syntaxTree(state).topNode, line);
  while (block !== null) {
    const list = lists.has(block.name);
    const inner: SyntaxNode | null = list ? childOn(block, line) : block.name === "ListItem" ? listOn(block, line) : null;
    // A blank line between a list's items is in none of them.
    if (inner === null && list) block = null;
    if (inner === null) break;
    block = inner;
  }
  return block === null ? { from: line.from, to: line.to } : { from: state.doc.lineAt(block.from).from, to: state.doc.lineAt(block.to).to };
}

const lists: ReadonlySet<string> = new Set(["BulletList", "OrderedList"]);

/** The child of `node` that holds part of `line`, if any. */
function childOn(node: SyntaxNode, line: Block): SyntaxNode | null {
  // The first child that ends on or after the line's start holds part of it when it starts by the line's end.
  const child = node.childAfter(line.from - 1);
  return child !== null && child.from <= line.to ? child : null;
}

/** The list inside a list item that holds part of `line`, if any. */
function listOn(item: SyntaxNode, line: Block): SyntaxNode | null {
  const child = childOn(item, line);
  return child !== null && lists.has(child.name) ? child : null;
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
