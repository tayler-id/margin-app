import { syntaxTree } from "@codemirror/language";
import type { Line, Range } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin } from "@codemirror/view";
import { treeDecorator } from "./headings";

const headingMark = Decoration.mark({ class: "cm-heading-mark" });
const listLine = Decoration.line({ class: "cm-list-line" });
const listMarker = Decoration.mark({ class: "cm-list-marker" });
const listText = Decoration.mark({ class: "cm-list-text" });
const inlineCode = Decoration.mark({ class: "cm-inline-code" });
const indentedCodeLine = Decoration.line({ class: "cm-code-indented" });

const afterMarker = /^[ \t]*(?:\[[ xX]\][ \t]+)?/;
const lineLead = /^[ \t>]*/;

/** The lines of `[from, to]` that fall inside `[start, end]`. */
function* linesWithin(view: EditorView, from: number, to: number, start: number, end: number): Generator<Line> {
  const { doc } = view.state;
  const last = doc.lineAt(Math.min(to, end)).number;
  for (let at = doc.lineAt(Math.max(from, start)).number; at <= last; at += 1) yield doc.line(at);
}

/** Marks in Source mode, SPEC "Editor typography" U14. */
function decorate(view: EditorView): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  /** Where each list line's text starts, by line. The tree visits a line's markers in order, so the last one stays. */
  const hangs = new Map<number, number>();
  const { doc } = view.state;
  const hang = (line: Line, at: number) => hangs.set(line.from, at);

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name.startsWith("ATXHeading")) {
          const mark = node.node.firstChild;
          const line = doc.lineAt(node.from);
          // An indented heading keeps its marks, and a heading with no text needs them to hold the line open.
          if (mark?.name !== "HeaderMark" || mark.from !== line.from) return true;
          const end = mark.to + (/^[ \t]*/.exec(doc.sliceString(mark.to, line.to))?.[0].length ?? 0);
          if (end < line.to) ranges.push(headingMark.range(line.from, end));
        } else if (node.name === "ListMark") {
          const line = doc.lineAt(node.from);
          hang(line, node.to + (afterMarker.exec(doc.sliceString(node.to, line.to))?.[0].length ?? 0));
        } else if ((node.name === "Paragraph" || node.name === "Task") && node.node.parent?.name === "ListItem") {
          const opening = doc.lineAt(node.from).number;
          for (const line of linesWithin(view, from, to, node.from, node.to)) {
            if (line.number > opening) hang(line, line.from + (lineLead.exec(line.text)?.[0].length ?? 0));
          }
        } else if (node.name === "InlineCode") {
          ranges.push(inlineCode.range(node.from, node.to));
        } else if (node.name === "CodeBlock") {
          for (const line of linesWithin(view, from, to, node.from, node.to)) ranges.push(indentedCodeLine.range(line.from));
        } else if (node.name === "FencedCode") {
          const first = doc.lineAt(node.from).number;
          const last = doc.lineAt(node.to).number;
          const closing = node.node.lastChild;
          const closed = last > first && closing?.name === "CodeMark" && doc.lineAt(closing.from).number === last;
          for (const line of linesWithin(view, from, to, node.from, node.to)) {
            const classes = ["cm-code-line"];
            if (line.number === first) classes.push("cm-code-first", "cm-code-fence");
            if (line.number === last) classes.push("cm-code-last");
            if (line.number === last && closed) classes.push("cm-code-fence");
            ranges.push(Decoration.line({ class: classes.join(" ") }).range(line.from));
          }
          return false;
        }
        return true;
      },
    });
  }
  for (const [start, at] of hangs) {
    const line = doc.lineAt(start);
    if (at <= line.from || at >= line.to) continue;
    ranges.push(listLine.range(line.from), listMarker.range(line.from, at), listText.range(at, line.to));
  }
  return Decoration.set(ranges, true);
}

/**
 * Outer decorations wrap the highlighter's spans. A hanging mark or a list's text has to stay one
 * element, and as a regular decoration it would split around each highlighted token.
 */
export const sourceMarks = ViewPlugin.fromClass(treeDecorator(decorate), {
  provide: (plugin) => EditorView.outerDecorations.of((view) => view.plugin(plugin)?.decorations ?? Decoration.none),
});
