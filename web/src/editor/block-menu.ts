import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { ChangeSpec, EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { toggleFence } from "./format";

/**
 * M33.4: the selection popover's block menu, with Edit Without Marks on. It names the block the
 * caret is in and changes the blocks the selection touches, as the slash menu's rows do, so a
 * heading's level or a list's kind changes without typing marks. A code block goes through the
 * fence command. Every other kind rewrites each line's prefix and keeps its indent and its text.
 */
export type BlockKind = "text" | "heading1" | "heading2" | "heading3" | "heading4" | "heading5" | "heading6" | "bullet" | "numbered" | "task" | "quote" | "code";

export const blockTitles: Readonly<Record<BlockKind, string>> = {
  text: "Text",
  heading1: "Heading 1",
  heading2: "Heading 2",
  heading3: "Heading 3",
  heading4: "Heading 4",
  heading5: "Heading 5",
  heading6: "Heading 6",
  bullet: "Bullet list",
  numbered: "Numbered list",
  task: "Task",
  quote: "Quote",
  code: "Code block",
};

/** The menu's kinds, in order. A heading deeper than 3 joins them while the caret is in one, so the menu can name it. */
export function menuKinds(current: BlockKind): BlockKind[] {
  const kinds: BlockKind[] = ["text", "heading1", "heading2", "heading3", "bullet", "numbered", "task", "quote", "code"];
  return kinds.includes(current) ? kinds : [...kinds.slice(0, 4), current, ...kinds.slice(4)];
}

const headings: Readonly<Record<string, BlockKind>> = { ATXHeading1: "heading1", ATXHeading2: "heading2", ATXHeading3: "heading3", ATXHeading4: "heading4", ATXHeading5: "heading5", ATXHeading6: "heading6", SetextHeading1: "heading1", SetextHeading2: "heading2" };

export function blockAt(state: EditorState, pos: number): BlockKind {
  const tree = ensureSyntaxTree(state, pos, 200) ?? syntaxTree(state);
  for (let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, 1); node; node = node.parent) {
    const heading = headings[node.name];
    if (heading) return heading;
    if (node.name === "FencedCode" || node.name === "CodeBlock") return "code";
    if (node.name === "ListItem") return node.getChild("Task") ? "task" : node.parent?.name === "OrderedList" ? "numbered" : "bullet";
    if (node.name === "Blockquote") return "quote";
  }
  return "text";
}

// One prefix a line may have: a heading's, a task's, a bullet's, a number's or a quote's, after its indent.
const prefix = /^([ \t]*)(?:#{1,6}[ \t]+|[-*+][ \t]+\[[ xX]\][ \t]+|[-*+][ \t]+|\d+[.)][ \t]+|>[ \t]?)?/;

const prefixes: Readonly<Record<Exclude<BlockKind, "code" | "numbered">, string>> = {
  text: "",
  heading1: "# ",
  heading2: "## ",
  heading3: "### ",
  heading4: "#### ",
  heading5: "##### ",
  heading6: "###### ",
  bullet: "- ",
  task: "- [ ] ",
  quote: "> ",
};

/**
 * The changes that make each non-blank line from `from` to `to` a block of `kind`. A selection
 * that ends at a line's start holds none of that line. A table's rows and a thematic break keep
 * their text, since a prefix would undo them, and a Setext heading loses its underline.
 */
export function blockChanges(state: EditorState, from: number, to: number, kind: Exclude<BlockKind, "code">): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  const { doc } = state;
  const first = doc.lineAt(from).number;
  const last = to > from && doc.lineAt(to).from === to ? doc.lineAt(to).number - 1 : doc.lineAt(to).number;
  const kept = new Set<number>();
  const underlines = new Set<number>();
  syntaxTree(state).iterate({
    from: doc.line(first).from,
    to: doc.line(last).to,
    enter: (node) => {
      if (node.name === "Table" || node.name === "HorizontalRule") {
        for (let at = doc.lineAt(node.from).number; at <= doc.lineAt(node.to).number; at += 1) kept.add(at);
        return false;
      }
      if (node.name === "SetextHeading1" || node.name === "SetextHeading2") underlines.add(doc.lineAt(node.to).number);
      return undefined;
    },
  });
  for (const at of underlines) {
    if (at > last) changes.push({ from: doc.line(at - 1).to, to: doc.line(at).to });
  }
  let number = 1;
  for (let at = first; at <= last; at += 1) {
    const line = doc.line(at);
    if (line.text.trim() === "" || kept.has(at)) continue;
    if (underlines.has(at)) {
      changes.push({ from: doc.line(at - 1).to, to: line.to });
      continue;
    }
    const [old = "", indent = ""] = prefix.exec(line.text) ?? [];
    const insert = kind === "numbered" ? `${number++}. ` : prefixes[kind];
    changes.push({ from: line.from + indent.length, to: line.from + old.length, insert });
  }
  return changes;
}

/** Makes the selection's blocks `kind`, in one undo step. */
export function setBlock(view: EditorView, kind: BlockKind): boolean {
  if (kind === "code") return toggleFence(view);
  const { from, to } = view.state.selection.main;
  view.dispatch({ changes: blockChanges(view.state, from, to, kind), userEvent: "input", annotations: isolateHistory.of("full"), scrollIntoView: true });
  return true;
}
