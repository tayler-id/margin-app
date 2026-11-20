import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { ChangeSpec, EditorState, TransactionSpec } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { codeConventions, editorPairs, fileNameFor, type FoundConfig, formatBody, splitBody } from "./editorconfig";
import { configOptions, type FoundPrettierConfig, prettierOptions, prettierParser, runPrettier } from "./prettier";

// M24.52: Format Code Blocks, in the palette, writes code blocks in the project's .editorconfig conventions,
// and M24.521 runs Prettier over a block in a language Prettier formats.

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
  /** The .editorconfig files from the note's folder upward, and the nearest Prettier config, or null for none. */
  configs(): Promise<{ files: readonly FoundConfig[]; prettier: FoundPrettierConfig | null }>;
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
  const state = view.state;
  void current
    .configs()
    .then(({ files, prettier }) => formatBlocks(state, state.selection.main.head, files, prettier))
    .then(
      ({ spec, said }) => {
        // A block typed into while Prettier ran would be written over, so the edit lands only on the text it read.
        if (spec !== null && view.state.doc.eq(state.doc)) view.dispatch(spec);
        else if (spec !== null) return current.notice("The note changed while Margin formatted it, so it left the code as it was.");
        current.notice(said);
      },
      () => current.notice("Margin could not read the project's .editorconfig."),
    );
  return true;
};

/**
 * The edit that writes the block at `pos`, or every block, as one change, and what to say. A block
 * in a language Prettier formats goes through Prettier with the options its config and .editorconfig
 * give a file named for the block, unless the config is one Margin cannot read, and every other
 * block as `formatCode` writes it.
 */
export async function formatBlocks(state: EditorState, pos: number, configs: readonly FoundConfig[], prettier: FoundPrettierConfig | null): Promise<{ spec: TransactionSpec | null; said: string }> {
  const blocks = blocksFor(state, pos);
  if (blocks.length === 0) return { spec: null, said: "This note has no code blocks." };
  const changes: ChangeSpec[] = [];
  const problems: string[] = [];
  let configProblem: string | null = null;
  let byPrettier = 0;
  let prettierBlocks = 0;
  const others: Block[] = [];
  for (const block of blocks) {
    const parser = prettierParser(block.language);
    const fileName = fileNameFor(block.language);
    const read = prettier === null ? { options: {} } : configOptions(prettier, fileName);
    if (parser === null || "problem" in read) {
      if (parser !== null && "problem" in read) configProblem = read.problem;
      others.push(block);
      continue;
    }
    prettierBlocks += 1;
    if (block.last < block.first) continue;
    const body = Array.from({ length: block.last - block.first + 1 }, (_, at) => state.doc.line(block.first + at).text);
    const split = splitBody(state.doc.line(block.open).text, body);
    if (split === null) continue;
    const result = await runPrettier(split.code.join("\n"), parser, prettierOptions(editorPairs(configs, fileName), read.options));
    if ("problem" in result) {
      problems.push(`Prettier could not read the ${block.language} block: ${result.problem}`);
      continue;
    }
    const written = result.text.split("\n").map((line) => (line === "" ? split.lead.trimEnd() : split.lead + line));
    if (written.length === body.length && written.every((line, at) => line === body[at])) continue;
    changes.push({ from: state.doc.line(block.first).from, to: state.doc.line(block.last).to, insert: written.join("\n") });
    byPrettier += 1;
  }
  const rest = others.length === 0 ? null : editorconfigChanges(state, others, configs);
  changes.push(...(rest?.changes ?? []));
  const byEditorconfig = rest?.changes.length ?? 0;
  const total = byPrettier + byEditorconfig;
  let said: string;
  if (byPrettier > 0 && byEditorconfig > 0) said = `Formatted ${total} code blocks, ${byPrettier} with Prettier and ${byEditorconfig} by .editorconfig.`;
  else if (byPrettier > 0) said = byPrettier === 1 ? "Formatted the code block with Prettier." : `Formatted ${byPrettier} code blocks with Prettier.`;
  else if (rest !== null && (byEditorconfig > 0 || prettierBlocks === 0)) said = rest.said;
  else said = prettierBlocks > 0 && problems.length === 0 ? "The code already follows Prettier." : "";
  const words = [configProblem, said, ...problems].filter((part): part is string => part !== null && part !== "").join(" ");
  changes.sort((a, b) => (a as { from: number }).from - (b as { from: number }).from);
  return { spec: changes.length === 0 ? null : { changes, userEvent: "input.format" }, said: words };
}

/** The .editorconfig edits for `blocks`, and what formatCode would say of them. */
function editorconfigChanges(state: EditorState, blocks: readonly Block[], configs: readonly FoundConfig[]): { changes: ChangeSpec[]; said: string } {
  if (configs.length === 0) return { changes: [], said: "No .editorconfig applies to this note." };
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
    return { changes, said: `No .editorconfig names an indent or trailing spaces for ${which}.` };
  }
  if (changes.length === 0) return { changes, said: "The code already follows .editorconfig." };
  return { changes, said: changes.length === 1 ? "Formatted the code block by .editorconfig." : `Formatted ${changes.length} code blocks by .editorconfig.` };
}
