import type { syntaxTree } from "@codemirror/language";
import type { EditorSelection, Text } from "@codemirror/state";
import { drawsImage, embedPath, imagePath } from "./inline-images";

type Tree = ReturnType<typeof syntaxTree>;

export type MarkKind = "emphasis" | "strong" | "strike" | "highlight" | "code" | "heading" | "linkTarget" | "wikiBrackets" | "bullet" | "taskBullet" | "number" | "task" | "quote" | "rule" | "image";

/** A stretch of Markdown syntax that hidden syntax can take out of view. `line` is 1-based. */
export interface Mark {
  from: number;
  to: number;
  kind: MarkKind;
  line: number;
}

/** The hideable marks in `ranges`, in document order. Nothing here can change the document. */
export function marksIn(tree: Tree, doc: Text, ranges: readonly { from: number; to: number }[], remoteImages = false): Mark[] {
  const marks: Mark[] = [];
  const oneLine = (from: number, to: number) => doc.lineAt(from).number === doc.lineAt(to).number;
  // A plugin may not replace a line break, so a mark that crosses one stays in view.
  const add = (from: number, to: number, kind: MarkKind) => {
    if (oneLine(from, to)) marks.push({ from, to, kind, line: doc.lineAt(from).number });
  };
  const spaceAfter = (at: number) => (doc.sliceString(at, at + 1) === " " ? 1 : 0);
  for (const { from, to } of ranges) {
    tree.iterate({
      from,
      to,
      enter: (node) => {
        const parent = node.node.parent;
        if (node.name === "Image") {
          // An image that will not draw keeps its source showing, or the line would read as blank.
          const path = imagePath(node.node, doc);
          if (path !== undefined && drawsImage(path, remoteImages)) add(node.from, node.to, "image");
          return false;
        }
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
        } else if (node.name === "ListMark") {
          if (parent?.parent?.name === "OrderedList") add(node.from, node.to, "number");
          // A checkbox stands in for a task's bullet, so the two never show together.
          else if (parent?.getChild("Task")) add(node.from, node.to + spaceAfter(node.to), "taskBullet");
          else add(node.from, node.to, "bullet");
        } else if (node.name === "TaskMarker") {
          add(node.from, node.to, "task");
        } else if (node.name === "QuoteMark") {
          add(node.from, node.to + spaceAfter(node.to), "quote");
        } else if (node.name === "HorizontalRule") {
          add(node.from, node.to, "rule");
        } else if (node.name === "WikiLink") {
          // An embed that is not an image stays as written. An alias shows in place of the note's name.
          const text = doc.sliceString(node.from, node.to);
          if (embedPath(text) !== undefined) add(node.from, node.to, "image");
          else if (!text.startsWith("!")) {
            const bar = text.indexOf("|");
            add(node.from, node.from + (bar < 0 ? 2 : bar + 1), "wikiBrackets");
            add(node.to - 2, node.to, "wikiBrackets");
          }
        } else if (node.name === "Link") {
          // Brackets with no target, like [TOC], are text the note means to show.
          const link = node.node;
          const [open, close] = link.getChildren("LinkMark");
          if (open && close && (link.getChild("URL") || link.getChild("LinkLabel")) && oneLine(close.from, link.to)) {
            add(open.from, open.to, "linkTarget");
            add(close.from, link.to, "linkTarget");
          }
        }
        return true;
      },
    });
  }
  return marks.sort((a, b) => a.from - b.from);
}

/** The marks to hide: all but those on a line with a caret or a selection end, or on `alsoShown`'s lines. `everywhere` hides the caret's lines' too (M33.1). */
export function hiddenMarks(marks: readonly Mark[], selection: EditorSelection, doc: Text, alsoShown: ReadonlySet<number> = new Set(), everywhere = false): Mark[] {
  const shown = new Set(alsoShown);
  for (const { anchor, head } of everywhere ? [] : selection.ranges) {
    shown.add(doc.lineAt(anchor).number);
    shown.add(doc.lineAt(head).number);
  }
  return marks.filter(({ line }) => !shown.has(line));
}
