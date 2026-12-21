import { syntaxTree } from "@codemirror/language";
import { type EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";

const row = Decoration.line({ class: "cm-table-row" });

function inTable(state: EditorState, pos: number): boolean {
  for (let node: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) {
    if (node.name === "Table") return true;
  }
  return false;
}

function rows(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const { doc } = view.state;
  let last = -1;
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name !== "Table") return;
        for (let line = doc.lineAt(node.from); line.from <= node.to; line = doc.line(line.number + 1)) {
          if (line.from > last) builder.add(line.from, line.from, row);
          last = Math.max(last, line.from);
          if (line.number === doc.lines) break;
        }
        return false;
      },
    });
  }
  return builder.finish();
}

/**
 * A table's rows stay on one line each, past the readable width (M24.41), so a wide table reads as
 * rows. The editor scrolls sideways to follow the caret along a row, and back to its start when
 * the caret goes to a line outside a table.
 */
export const wideTables = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = rows(view);
    }
    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) this.decorations = rows(update.view);
      if (!update.selectionSet) return;
      const { view } = update;
      const head = view.state.selection.main.head;
      if (inTable(view.state, view.state.doc.lineAt(head).from)) return;
      view.requestMeasure({
        read: () => view.scrollDOM.scrollLeft,
        write: (left) => {
          if (left > 0) view.scrollDOM.scrollLeft = 0;
        },
      });
    }
  },
  { decorations: (plugin) => plugin.decorations },
);
