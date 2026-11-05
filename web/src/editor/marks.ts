import type { syntaxTree } from "@codemirror/language";
import type { EditorSelection, Text } from "@codemirror/state";

type Tree = ReturnType<typeof syntaxTree>;

export type MarkKind = "emphasis" | "strong" | "strike" | "highlight" | "code" | "heading" | "linkTarget";

/** A stretch of Markdown syntax that hidden syntax can take out of view. `line` is 1-based. */
export interface Mark {
  from: number;
  to: number;
  kind: MarkKind;
  line: number;
}

/** The hideable marks in `ranges`, in document order. Nothing here can change the document. */
export function marksIn(tree: Tree, doc: Text, ranges: readonly { from: number; to: number }[]): Mark[] {
  const marks: Mark[] = [];
  const add = (from: number, to: number, kind: MarkKind) => marks.push({ from, to, kind, line: doc.lineAt(from).number });
  for (const { from, to } of ranges) {
    tree.iterate({
      from,
      to,
      enter: (node) => {
        const parent = node.node.parent;
        if (node.name === "EmphasisMark") add(node.from, node.to, parent?.name === "StrongEmphasis" ? "strong" : "emphasis");
        else if (node.name === "StrikethroughMark") add(node.from, node.to, "strike");
        else if (node.name === "HighlightMark") add(node.from, node.to, "highlight");
        else if (node.name === "CodeMark" && parent?.name === "InlineCode") add(node.from, node.to, "code");
        else if (node.name === "HeaderMark" && parent?.name.startsWith("ATXHeading")) {
          const line = doc.lineAt(node.from);
          if (node.from === parent.from) {
            // A heading with no text keeps its marks, or the line would read as blank.
            const end = node.to + (/^[ \t]*/.exec(doc.sliceString(node.to, line.to))?.[0].length ?? 0);
            if (end < line.to) add(node.from, end, "heading");
          } else {
            add(node.from - (/[ \t]*$/.exec(doc.sliceString(line.from, node.from))?.[0].length ?? 0), node.to, "heading");
          }
        } else if (node.name === "Link") {
          // Brackets with no target, like [TOC], are text the note means to show.
          const link = node.node;
          const [open, close] = link.getChildren("LinkMark");
          if (open && close && (link.getChild("URL") || link.getChild("LinkLabel"))) {
            add(open.from, open.to, "linkTarget");
            add(close.from, link.to, "linkTarget");
          }
        }
      },
    });
  }
  return marks.sort((a, b) => a.from - b.from);
}

/** The marks to hide: all but those on a line with a caret or a selection end, or on `alsoShown`'s lines. */
export function hiddenMarks(marks: readonly Mark[], selection: EditorSelection, doc: Text, alsoShown: ReadonlySet<number> = new Set()): Mark[] {
  const shown = new Set(alsoShown);
  for (const { anchor, head } of selection.ranges) {
    shown.add(doc.lineAt(anchor).number);
    shown.add(doc.lineAt(head).number);
  }
  return marks.filter(({ line }) => !shown.has(line));
}
