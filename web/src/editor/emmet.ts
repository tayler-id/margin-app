import { indentUnit } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import { emmetIn, emmetLanguage, emmetParts } from "../emmet/expand";
import type { SnippetPart } from "../snippets/parse";
import { putSnippet, scopeAt } from "./snippets";

/** An Emmet abbreviation in the note, in note offsets, with the snippet it expands to. */
export interface EmmetAbbreviation {
  readonly from: number;
  readonly to: number;
  readonly parts: readonly SnippetPart[];
}

/**
 * The Emmet abbreviation before a caret on a code line of an html, css or related block (M39.7),
 * when emmet can expand it. A selection has none, and neither has prose, front matter, inline code
 * or a block in any other language.
 */
export function emmetAt(state: EditorState): EmmetAbbreviation | null {
  const { main } = state.selection;
  if (!main.empty) return null;
  const scope = scopeAt(state, main.head);
  const language = scope !== null && scope !== "prose" ? emmetLanguage(scope.fence) : null;
  if (!language) return null;
  const line = state.doc.lineAt(main.head);
  const found = emmetIn(line.text, main.head - line.from, language);
  const parts = found && emmetParts(found.abbreviation, language, state.facet(indentUnit));
  return found && parts ? { from: line.from + found.from, to: line.from + found.to, parts } : null;
}

/** Tab on an Emmet abbreviation. The expansion takes its place in one step of undo, its empty places as fields. */
export const expandEmmet: Command = (view) => {
  const found = emmetAt(view.state);
  if (!found) return false;
  putSnippet(view, found.parts, found.from, found.to);
  return true;
};
