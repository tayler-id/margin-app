import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";

export interface AIScope {
  kind: "selection" | "section" | "note";
  /** What the Send bar calls it, when the kind says too little. */
  name?: string;
  from: number;
  to: number;
}

const blockNames: Readonly<Record<string, string>> = { FencedCode: "code block", CodeBlock: "code block", BlockMath: "equation", InlineMath: "equation" };

/** Every heading of the note, in order, with where it starts and its level. */
export function headings(state: EditorState): { from: number; level: number }[] {
  const found: { from: number; level: number }[] = [];
  (ensureSyntaxTree(state, state.doc.length, 200) ?? syntaxTree(state)).iterate({
    enter: (node) => {
      const level = /^(?:ATX|Setext)Heading([1-6])$/.exec(node.name)?.[1];
      if (level === undefined) return true;
      found.push({ from: node.from, level: Number(level) });
      return false;
    },
  });
  return found;
}

/** Up to the last character that is not white space, so the blank lines before a heading stay out of a run. */
function trimmedEnd(state: EditorState, from: number, to: number): number {
  return from + state.sliceDoc(from, to).trimEnd().length;
}

/** The selection, or the code block or equation around the caret. Null when the caret is in neither. */
export function blockScope(state: EditorState): AIScope | null {
  const { main } = state.selection;
  if (!main.empty) return scopeOf(state);
  const tree = ensureSyntaxTree(state, main.head, 200) ?? syntaxTree(state);
  for (let node: SyntaxNode | null = tree.resolveInner(main.head, 0); node; node = node.parent) {
    const name = blockNames[node.name];
    if (name !== undefined) return { kind: "section", name, from: node.from, to: node.to };
  }
  return null;
}

/** What a run reads when a section is too little for it. */
export function wideScope(state: EditorState, reads: "selectionOrNote" | "note"): AIScope {
  const scope = scopeOf(state);
  if (reads === "selectionOrNote" && scope.kind === "selection") return scope;
  return { kind: "note", from: 0, to: trimmedEnd(state, 0, state.doc.length) };
}

/** What a run reads: the selection, then the caret's section, then the note. */
export function scopeOf(state: EditorState): AIScope {
  const { main } = state.selection;
  if (!main.empty) {
    const whole = main.from === 0 && main.to >= trimmedEnd(state, 0, state.doc.length);
    return { kind: whole ? "note" : "selection", from: main.from, to: main.to };
  }
  const all = headings(state);
  const current = all.filter(({ from }) => from <= main.head).at(-1);
  if (!current) return { kind: "note", from: 0, to: trimmedEnd(state, 0, state.doc.length) };
  const next = all.find(({ from, level }) => from > current.from && level <= current.level);
  return { kind: "section", from: current.from, to: trimmedEnd(state, current.from, next?.from ?? state.doc.length) };
}
