import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { ChangeSpec, EditorState, TransactionSpec } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { codeConventions, fileNameFor, type FoundConfig, formatBody } from "./editorconfig";

// M24.52: Format Code Blocks, in the palette, writes code blocks in the project's .editorconfig conventions.

/** A fenced block by its lines: the opening fence's, then the first and last between the fences, and its language. */
interface Block {
  open: number;
  first: number;
  last: number;
  language: string;
}

function blockOf(state: EditorState, node: SyntaxNode): Block {
  const open = state.doc.lineAt(node.from).number;
  const marks = node.getChildren("CodeMark");
  const closing = marks.length > 1 ? marks[marks.length - 1] : undefined;
  const last = closing === undefined ? state.doc.lineAt(node.to).number : state.doc.lineAt(closing.from).number - 1;
  const info = node.getChild("CodeInfo");
  const language = info === null ? "" : (/^\S*/.exec(state.sliceDoc(info.from, info.to))?.[0] ?? "");
  return { open, first: open + 1, last, language };
}

/** The fenced block that holds `pos`, or every fenced block in the note when none does. */
function blocksFor(state: EditorState, pos: number): Block[] {
  const tree = ensureSyntaxTree(state, state.doc.length, 500) ?? syntaxTree(state);
  for (const side of [-1, 1] as const) {
    for (let node: SyntaxNode | null = tree.resolveInner(pos, side); node; node = node.parent) {
      if (node.name === "FencedCode") return [blockOf(state, node)];
    }
  }
  const blocks: Block[] = [];
  tree.iterate({
    enter: (node) => {
      if (node.name !== "FencedCode") return true;
      blocks.push(blockOf(state, node.node));
      return false;
    },
  });
  return blocks;
}

/**
 * The edit that writes the block at `pos`, or every block, in the conventions `configs` give each
 * block's language, as one change, and what to say. A block whose lines lack its quote marks is
 * left as written.
 */
export function formatCode(state: EditorState, pos: number, configs: readonly FoundConfig[]): { spec: TransactionSpec | null; said: string } {
  const blocks = blocksFor(state, pos);
  if (blocks.length === 0) return { spec: null, said: "This note has no code blocks." };
  if (configs.length === 0) return { spec: null, said: "No .editorconfig applies to this note." };
  const changes: ChangeSpec[] = [];
  let named = 0;
  for (const block of blocks) {
    const conventions = codeConventions(configs, fileNameFor(block.language));
    if (conventions.style === undefined && conventions.trim === undefined) continue;
    named += 1;
    if (block.last < block.first) continue;
    const body = Array.from({ length: block.last - block.first + 1 }, (_, at) => state.doc.line(block.first + at).text);
    const written = formatBody(state.doc.line(block.open).text, body, conventions);
    if (written === null || written.every((line, at) => line === body[at])) continue;
    changes.push({ from: state.doc.line(block.first).from, to: state.doc.line(block.last).to, insert: written.join("\n") });
  }
  if (named === 0) {
    const which = blocks.length === 1 ? (blocks[0]?.language || "code with no language") : "these code blocks";
    return { spec: null, said: `No .editorconfig names an indent or trailing spaces for ${which}.` };
  }
  if (changes.length === 0) return { spec: null, said: "The code already follows .editorconfig." };
  const said = changes.length === 1 ? "Formatted the code block by .editorconfig." : `Formatted ${changes.length} code blocks by .editorconfig.`;
  return { spec: { changes, userEvent: "input.format" }, said };
}

/** What the command asks of native and the page. */
export interface CodeFormatHost {
  configs(): Promise<readonly FoundConfig[]>;
  notice(text: string): void;
}

let host: CodeFormatHost | undefined;

export function connectCodeFormat(next: CodeFormatHost): void {
  host = next;
}

/** Format Code Blocks: the block at the caret, or every block in the note, in the project's conventions. */
export const formatCodeBlocks: Command = (view) => {
  const current = host;
  if (current === undefined) return false;
  void current.configs().then(
    (configs) => {
      const { spec, said } = formatCode(view.state, view.state.selection.main.head, configs);
      if (spec !== null) view.dispatch(spec);
      current.notice(said);
    },
    () => current.notice("Margin could not read the project's .editorconfig."),
  );
  return true;
};
