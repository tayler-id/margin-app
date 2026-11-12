import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/** A note's title and folder from its id, so `Work/Plans.md` is Plans in Work. */
export function titleOf(id: string): { title: string; folder: string } {
  const slash = id.lastIndexOf("/");
  return { title: id.slice(slash + 1).replace(/\.md$/i, ""), folder: slash < 0 ? "" : id.slice(0, slash) };
}

export interface WikilinkOption {
  label: string;
  /** The note's folder, shown beside its title. */
  detail?: string;
  /** What goes between the brackets. */
  target: string;
}

/**
 * One option per note. A title no other note shares links by title, the way a wikilink usually
 * reads. Titles that repeat, ignoring case, link by path without `.md`, which native resolves
 * before titles.
 */
export function wikilinkOptions(ids: readonly string[]): WikilinkOption[] {
  const notes = ids.map((id) => ({ id, ...titleOf(id) }));
  const count = new Map<string, number>();
  for (const { title } of notes) count.set(title.toLowerCase(), (count.get(title.toLowerCase()) ?? 0) + 1);
  return notes.map(({ id, title, folder }) => ({
    label: title,
    ...(folder ? { detail: folder } : {}),
    target: (count.get(title.toLowerCase()) ?? 0) > 1 ? id.replace(/\.md$/i, "") : title,
  }));
}

export const code: ReadonlySet<string> = new Set(["InlineCode", "FencedCode", "CodeBlock", "CodeText", "HTMLBlock", "CommentBlock"]);
/** The places that are not prose, where the slash menu stays shut and a prose snippet does not expand. */
export const notProse: ReadonlySet<string> = new Set([...code, "FrontMatter", "InlineMath", "BlockMath"]);

/** Whether `pos` sits inside a node named in `names`. */
export function inside(state: EditorState, pos: number, names: ReadonlySet<string>): boolean {
  for (let node: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (names.has(node.name)) return true;
  }
  return false;
}

/** Puts `target` between the brackets, adds the closing brackets unless they already follow, and puts the caret after them. */
function insertLink(view: EditorView, target: string, from: number, to: number): void {
  const close = view.state.sliceDoc(to, to + 2) === "]]" ? "" : "]]";
  view.dispatch({
    changes: { from, to, insert: target + close },
    selection: EditorSelection.cursor(from + target.length + 2),
    scrollIntoView: true,
    userEvent: "input.complete",
  });
}

const typedQuery = /\[\[[^[\]|#\n]*$/;
const stillQuery = /^[^[\]|#\n]*$/;

/**
 * Typing `[[` opens a list of note titles, outside code and only in flavors with wikilinks. The
 * page asks native for the notes once each time the list opens, and typing filters that answer.
 */
export function wikilinkSource(listNotes: () => Promise<readonly string[]>, enabled: () => boolean) {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const typed = context.matchBefore(typedQuery);
    if (!typed || !enabled() || inside(context.state, typed.from, code)) return null;
    const ids = await listNotes();
    if (context.aborted) return null;
    return {
      from: typed.from + 2,
      options: wikilinkOptions(ids).map(({ label, detail, target }) => ({
        label,
        ...(detail ? { detail } : {}),
        apply: (view: EditorView, _: unknown, from: number, to: number) => insertLink(view, target, from, to),
      })),
      validFor: stillQuery,
    };
  };
}
