import { codeFolding, foldable, foldedRanges, foldEffect, syntaxTree, unfoldEffect } from "@codemirror/language";
import { type EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";

const heading = /^(?:ATX|Setext)Heading[1-6]$/;

/** The fold that hides the section under the heading ending at `lineEnd`, if one is folded. */
function foldedUnder(state: EditorState, lineEnd: number): { from: number; to: number } | null {
  let found: { from: number; to: number } | null = null;
  foldedRanges(state).between(lineEnd, lineEnd, (from, to) => {
    found = { from, to };
  });
  return found;
}

/**
 * Folds the innermost heading section that holds the caret and puts the caret at the end of its
 * heading, so typing never lands in hidden text. CodeMirror's own foldCode folds only a block that
 * starts on the caret's line, which is a paragraph or a fence as often as a section.
 */
export function foldSection(view: EditorView): boolean {
  const { state } = view;
  const head = state.selection.main.head;
  let section = null as { from: number; to: number } | null;
  syntaxTree(state).iterate({
    to: head,
    enter: (node) => {
      if (!heading.test(node.name)) return node.name === "Document";
      const line = state.doc.lineAt(node.from);
      const range = foldable(state, line.from, line.to);
      // Sections nest, so the last heading above the caret whose section reaches it is the innermost.
      if (range !== null && head <= range.to) section = range;
      return false;
    },
  });
  if (section === null) return false;
  const { from, to } = section;
  view.dispatch({ effects: foldEffect.of({ from, to }), selection: { anchor: from } });
  return true;
}

/** Folds or opens the section under the heading at `pos`. */
function toggle(view: EditorView, pos: number): void {
  const line = view.state.doc.lineAt(pos);
  const folded = foldedUnder(view.state, line.to);
  if (folded !== null) {
    view.dispatch({ effects: unfoldEffect.of(folded) });
    return;
  }
  const range = foldable(view.state, line.from, line.to);
  if (range !== null) view.dispatch({ effects: foldEffect.of(range) });
}

class FoldToggle extends WidgetType {
  constructor(
    readonly folded: boolean,
    readonly at: number,
    readonly level: number,
  ) {
    super();
  }

  override eq(other: FoldToggle): boolean {
    return other.folded === this.folded && other.at === this.at && other.level === this.level;
  }

  toDOM(view: EditorView): HTMLElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cm-fold-toggle";
    button.dataset.level = String(this.level);
    button.setAttribute("aria-label", this.folded ? "Unfold section" : "Fold section");
    button.setAttribute("aria-expanded", String(!this.folded));
    button.addEventListener("click", () => toggle(view, view.posAtDOM(button)));
    return button;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

/** A toggle in the margin before each heading whose section can fold. */
const toggles = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }

    update(update: ViewUpdate): void {
      // A fold that runs to the end of the note leaves viewportChanged unset, so the folds are
      // compared too, as CodeMirror's fold gutter does. A finished parse changes the tree.
      const folds = foldedRanges(update.state) !== foldedRanges(update.startState);
      if (update.viewportChanged || folds || syntaxTree(update.state) !== syntaxTree(update.startState)) this.decorations = this.build(update.view);
    }

    build(view: EditorView): DecorationSet {
      const builder = new RangeSetBuilder<Decoration>();
      for (const { from, to } of view.visibleRanges) {
        syntaxTree(view.state).iterate({
          from,
          to,
          enter: (node) => {
            if (!heading.test(node.name)) return node.name === "Document";
            const line = view.state.doc.lineAt(node.from);
            if (foldable(view.state, line.from, line.to) !== null) {
              const folded = foldedUnder(view.state, line.to) !== null;
              builder.add(line.from, line.from, Decoration.widget({ widget: new FoldToggle(folded, line.from, Number(node.name.slice(-1))), side: -1 }));
            }
            return false;
          },
        });
      }
      return builder.finish();
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/** Folding a heading's section (M16.6): CodeMirror's folds, which the editor state keeps, and the margin's toggles. */
export const headingFolds = [codeFolding(), toggles];
