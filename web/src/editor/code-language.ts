import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type EditorState, StateEffect, StateField, type TransactionSpec } from "@codemirror/state";
import { type Command, type EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { jumpListPanel, type JumpRow } from "./list-panel";

// M24.31: Set Code Language… picks a fenced block's language from the ones the preview highlights.

/** Where a fenced block's language sits in its opening fence, and what it is. */
export interface Fence {
  from: number;
  to: number;
  language: string;
}

export type LanguageRow = JumpRow;

/** The fenced code block at `pos`: where its language sits in the opening fence, and what it is, empty for none. Null outside one. */
export function fenceAt(state: EditorState, pos: number): Fence | null {
  const tree = ensureSyntaxTree(state, state.doc.length, 500) ?? syntaxTree(state);
  for (const side of [-1, 1] as const) {
    for (let node: SyntaxNode | null = tree.resolveInner(pos, side); node; node = node.parent) {
      if (node.name !== "FencedCode") continue;
      const mark = node.getChild("CodeMark");
      if (!mark) return null;
      const info = node.getChild("CodeInfo");
      if (!info) return { from: mark.to, to: mark.to, language: "" };
      const language = /^\S*/.exec(state.sliceDoc(info.from, info.to))?.[0] ?? "";
      return { from: info.from, to: info.from + language.length, language };
    }
  }
  return null;
}

/** Writes `name` as the block's language, in place of any it had, keeping what follows it in the fence, in one edit. */
export function setLanguage(fence: Fence, name: string): TransactionSpec {
  return { changes: { from: fence.from, to: fence.to, insert: name }, userEvent: "input.language" };
}

/** One row per language the preview highlights, by the name a fence writes, with its full name below. */
export function languageRows(languages: readonly { id: string; name: string }[]): LanguageRow[] {
  return [...languages].sort((a, b) => a.id.localeCompare(b.id)).map(({ id, name }) => ({ text: id, detail: name }));
}

/** What the command asks of the page: the languages the preview highlights, loaded when first asked, and a notice. */
export interface LanguageHost {
  languages(): Promise<readonly { id: string; name: string }[]>;
  notice(text: string): void;
}

let host: LanguageHost | undefined;

export function connectCodeLanguages(next: LanguageHost): void {
  host = next;
}

const showLanguages = StateEffect.define<readonly LanguageRow[] | null>();

const shownLanguages = StateField.define<readonly LanguageRow[] | null>({
  create: () => null,
  update(rows, transaction) {
    for (const effect of transaction.effects) if (effect.is(showLanguages)) rows = effect.value;
    return rows;
  },
  provide: (field) => showPanel.from(field, (rows) => (rows ? createList : null)),
});

function closeList(view: EditorView): void {
  view.dispatch({ effects: showLanguages.of(null) });
  view.focus();
}

function createList(view: EditorView): Panel {
  return jumpListPanel<LanguageRow>(view, {
    placeholder: "Filter languages",
    label: "Languages",
    rows: (state) => state.field(shownLanguages) ?? [],
    none: "No languages",
    noMatch: "No matching languages",
    stale: (update) => update.startState.field(shownLanguages) !== update.state.field(shownLanguages),
    jump: (row) => {
      closeList(view);
      const fence = fenceAt(view.state, view.state.selection.main.head);
      if (fence) view.dispatch(setLanguage(fence, row.text));
    },
    close: () => closeList(view),
  });
}

/** Set Code Language…: lists the languages with the caret in a fenced block, and says what to do outside one. */
export const setCodeLanguage: Command = (view) => {
  if (!host) return false;
  if (!fenceAt(view.state, view.state.selection.main.head)) {
    host.notice("Put the caret in a fenced code block to set its language.");
    return true;
  }
  void host.languages().then((languages) => {
    view.dispatch({ effects: showLanguages.of(languageRows(languages)) });
    getPanel(view, createList)?.dom.querySelector("input")?.focus();
  });
  return true;
};

export const codeLanguagePicker = [shownLanguages];
