import { syntaxTree } from "@codemirror/language";
import type { Range } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";

const lines = [1, 2, 3, 4, 5, 6].map((level) => Decoration.line({ class: `cm-heading cm-heading-${level}` }));

/** A class on each heading's lines in view, so the theme can size the whole line (U13). */
function decorate(view: EditorView): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const { doc } = view.state;
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        const level = /^(?:ATX|Setext)Heading([1-6])$/.exec(node.name)?.[1];
        if (level === undefined) return true;
        const line = lines[Number(level) - 1];
        if (line === undefined) return false;
        for (let at = doc.lineAt(node.from).number, last = doc.lineAt(node.to).number; at <= last; at += 1) {
          ranges.push(line.range(doc.line(at).from));
        }
        return false;
      },
    });
  }
  return Decoration.set(ranges, true);
}

/** A plugin class that keeps `decorate`'s set current as the text, the viewport or the parse changes. */
export const treeDecorator = (decorate: (view: EditorView) => DecorationSet) =>
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = decorate(view);
    }

    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
        this.decorations = decorate(update.view);
      }
    }
  };

export const headingLines = ViewPlugin.fromClass(treeDecorator(decorate), { decorations: (plugin) => plugin.decorations });
