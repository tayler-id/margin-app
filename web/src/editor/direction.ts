import { Facet, RangeSetBuilder } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import type { TextDirection } from "../bridge/protocol";

/** The open note's direction (M24.351): auto reads each line by its first letter, ltr and rtl set every line. */
export const noteDirection = Facet.define<TextDirection, TextDirection>({ combine: (values) => values.at(-1) ?? "auto" });

const marks = { auto: Decoration.line({ attributes: { dir: "auto" } }), ltr: Decoration.line({ attributes: { dir: "ltr" } }), rtl: Decoration.line({ attributes: { dir: "rtl" } }) };

function visibleLines(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const mark = marks[view.state.facet(noteDirection)];
  let last = -1;
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = view.state.doc.lineAt(pos);
      if (line.from > last) builder.add(line.from, line.from, mark);
      last = line.from;
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

const lines = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = visibleLines(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged || update.startState.facet(noteDirection) !== update.state.facet(noteDirection)) this.decorations = visibleLines(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/**
 * M24.35: each line runs in the direction of its own first strong letter, through `dir="auto"` on
 * the line, and CodeMirror reads each rendered line's direction, so the caret and the arrow keys
 * follow it.
 */
export const lineDirections = [EditorView.perLineTextDirection.of(true), lines];
