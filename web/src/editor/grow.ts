import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState, StateEffect, StateField } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { headings } from "../ai/scope";

export interface Grown {
  readonly from: number;
  readonly to: number;
}

const sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });
/** The pieces of syntax whose text is prose, where a sentence is a step of its own. */
const prose = new Set(["Paragraph", "TableCell"]);
/** In code a line is a step, since a line there is a statement more often than a sentence is. */
const code = new Set(["CodeText", "FencedCode", "CodeBlock"]);

/**
 * Everything around a selection that holds it whole and is larger than it, smallest first (M24.1):
 * the word at a caret, the sentence, each piece of syntax up to the note, a code block's line,
 * and each heading's section. Expand Selection takes the first.
 */
export function largerThan(state: EditorState, from: number, to: number): Grown[] {
  const found: Grown[] = [];
  const add = (start: number, end: number): void => {
    if (start <= from && to <= end && end - start > to - from && !found.some((one) => one.from === start && one.to === end)) found.push({ from: start, to: end });
  };
  const word = state.wordAt(from);
  if (word) add(word.from, word.to);
  const tree = ensureSyntaxTree(state, state.doc.length, 200) ?? syntaxTree(state);
  // Each piece of syntax from the caret outward. One that does not hold the whole selection is passed over.
  for (let node: SyntaxNode | null = tree.resolveInner(from, 1); node; node = node.parent) {
    add(node.from, node.to);
    if (prose.has(node.name)) {
      // A line break inside a paragraph is a space to a reader, and to the segmenter it would end the sentence.
      for (const { index, segment } of sentences.segment(state.sliceDoc(node.from, node.to).replace(/\n/g, " "))) add(node.from + index, node.from + index + segment.trimEnd().length);
    }
    if (code.has(node.name)) {
      const line = state.doc.lineAt(from);
      add(line.from, line.to);
    }
  }
  // A heading's section runs to the next heading of its level or above, without the blank lines before that one.
  const all = headings(state);
  for (const [at, heading] of all.entries()) {
    const next = all.slice(at + 1).find(({ level }) => level <= heading.level);
    const end = next?.from ?? state.doc.length;
    add(heading.from, heading.from + state.sliceDoc(heading.from, end).trimEnd().length);
  }
  // The note itself, which the syntax tree may not reach the end of while a long note is still being read.
  add(0, state.doc.length);
  return found.sort((a, b) => a.to - a.from - (b.to - b.from));
}

const grow = StateEffect.define<Grown>();
const shrink = StateEffect.define<null>();

/** The selections Expand Selection grew from, newest last, so Shrink Selection goes back the way it came. Any other move of the selection, and any edit, empties it. */
const grownFrom = StateField.define<readonly Grown[]>({
  create: () => [],
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(grow)) return [...value, effect.value];
      if (effect.is(shrink)) return value.slice(0, -1);
    }
    return transaction.docChanged || transaction.selection ? [] : value;
  },
});

export const growing = [grownFrom];

/** Expand Selection (M24.1): the next larger thing around the selection. */
export const expandSelection: Command = (view) => {
  const { from, to } = view.state.selection.main;
  const next = largerThan(view.state, from, to)[0];
  if (!next) return false;
  view.dispatch({ selection: EditorSelection.range(next.from, next.to), effects: grow.of({ from, to }), userEvent: "select" });
  return true;
};

/** Shrink Selection: back to what the last Expand Selection grew from. With nothing to go back to it does nothing. */
export const shrinkSelection: Command = (view) => {
  const last = view.state.field(grownFrom, false)?.at(-1);
  if (!last) return false;
  view.dispatch({ selection: EditorSelection.range(last.from, last.to), effects: shrink.of(null), userEvent: "select" });
  return true;
};
