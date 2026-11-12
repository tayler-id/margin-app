import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { sqlOf } from "../flavors/front-matter";
import { schemaCompletion } from "../schema/complete";
import { parseSchema } from "../schema/parse";
import type { SnippetTable } from "../snippets/builtin";
import { schemaFallback } from "./schema";
import { choiceSource } from "./snippets";

type Node = ReturnType<typeof syntaxTree>["topNode"];

/**
 * Whether `pos` is in a fenced block whose language is sql, by the tree the editor already has.
 * A keystroke in prose stops here, before the note's text is read at all.
 */
function inSqlFence(state: EditorState, pos: number): boolean {
  for (let node: Node | null = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (node.name !== "FencedCode") continue;
    const info = node.getChild("CodeInfo");
    return info !== null && state.sliceDoc(info.from, info.to).trim().split(/\s+/)[0]?.toLowerCase() === "sql";
  }
  return false;
}

/**
 * The note's tables, for a foreign key snippet's choices (M21.4). Outside a sql block there are
 * none to give, and the note is not read.
 */
export function snippetTables(state: EditorState): SnippetTable[] {
  if (!inSqlFence(state, state.selection.main.head)) return [];
  const note = state.doc.toString();
  const { tables } = parseSchema(note, sqlOf(note, schemaFallback(state)).dialect);
  return [...tables.values()].map((table) => ({
    name: table.name,
    columns: table.columns.map(({ name }) => name),
    key: table.constraints.flatMap((each) => (each.kind === "primaryKey" ? each.columns.map(({ name }) => name) : [])),
  }));
}

/**
 * The schema's source for the editor's one completion list (M21.1). The list opens with nothing
 * typed only where a name from the note must go, as after REFERENCES. A type or an option waits
 * for a letter, and a word typed out in full is not offered, so Enter after it is a new line.
 * While a snippet's field is offering its own choices, this source offers nothing.
 */
export function schemaSource() {
  return (context: CompletionContext): CompletionResult | null => {
    if (!inSqlFence(context.state, context.pos)) return null;
    // A snippet's field with choices of its own shows those alone. The editor would put both lists in one.
    if (choiceSource(context)) return null;
    const found = schemaCompletion(context.state.doc.toString(), context.pos, schemaFallback(context.state));
    if (!found) return null;
    const typed = context.state.sliceDoc(found.from, context.pos).toLowerCase();
    if (typed === "" && !found.eager && !context.explicit) return null;
    const options: Completion[] = found.options
      .filter(({ label }) => label.toLowerCase() !== typed)
      // The list's own order is by letter. A boost keeps the order given, which is the one that helps.
      .map(({ label, detail, insert }, at) => ({ label, boost: Math.max(-99, 99 - at), ...(detail ? { detail } : {}), ...(insert ? { apply: insert } : {}) }));
    return options.length > 0 ? { from: found.from, options } : null;
  };
}
