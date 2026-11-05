import { EditorSelection, type EditorState, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, getPanel, type Panel, showPanel, type ViewUpdate } from "@codemirror/view";
import { findAll, type Span } from "./highlight";

interface FindState {
  open: boolean;
  replacing: boolean;
  query: string;
  /** Every match of the query while the bar is open. */
  matches: Span[];
}

const changeFind = StateEffect.define<Partial<Pick<FindState, "open" | "replacing" | "query">>>();

const findState = StateField.define<FindState>({
  create: () => ({ open: false, replacing: false, query: "", matches: [] }),
  update(value, transaction) {
    let next = value;
    for (const effect of transaction.effects) if (effect.is(changeFind)) next = { ...next, ...effect.value };
    if (!next.open) return next.matches.length > 0 ? { ...next, matches: [] } : next;
    if (next !== value || transaction.docChanged) return { ...next, matches: findAll(transaction.state.doc.toString(), next.query) };
    return next;
  },
  provide: (field) => showPanel.from(field, (state) => (state.open ? createPanel : null)),
});

/** The open find bar's matches, the same array until they change. */
export const findMatches = (state: EditorState): readonly Span[] => state.field(findState).matches;

/** The lines that hold a match of the open find bar, which hidden syntax leaves showing. */
export function findMatchLines(state: EditorState): ReadonlySet<number> {
  const lines = new Set<number>();
  for (const { from, to } of findMatches(state)) {
    lines.add(state.doc.lineAt(from).number);
    lines.add(state.doc.lineAt(to).number);
  }
  return lines;
}

function matchesOf(state: EditorState): Span[] {
  const find = state.field(findState);
  return find.open ? find.matches : findAll(state.doc.toString(), find.query);
}

function currentIndex(state: EditorState, matches: Span[]): number {
  const { from, to } = state.selection.main;
  return matches.findIndex((match) => match.from === from && match.to === to);
}

const matchMark = Decoration.mark({ class: "cm-find-match" });
const currentMark = Decoration.mark({ class: "cm-find-match cm-find-current" });

const findMarks = EditorView.decorations.compute([findState, "selection"], (state) => {
  const { matches } = state.field(findState);
  const current = currentIndex(state, matches);
  return Decoration.set(matches.map((match, index) => (index === current ? currentMark : matchMark).range(match.from, match.to)));
});

function select(view: EditorView, match: Span | undefined): void {
  if (match) view.dispatch({ selection: EditorSelection.range(match.from, match.to), scrollIntoView: true });
}

/** Selects the next match after the selection, or the previous one before it, wrapping at the ends. */
function step(view: EditorView, forward: boolean): boolean {
  if (view.state.field(findState).query === "") return openFind(view, false);
  const matches = matchesOf(view.state);
  const { from, to } = view.state.selection.main;
  select(view, forward ? (matches.find((match) => match.from >= to) ?? matches[0]) : (matches.findLast((match) => match.to <= from) ?? matches.at(-1)));
  return true;
}

function fieldOf(view: EditorView, name: "find" | "replace"): HTMLInputElement | null {
  return getPanel(view, createPanel)?.dom.querySelector<HTMLInputElement>(`input[name="${name}"]`) ?? null;
}

/** Opens the bar, with the replace row when `replacing`, and puts the caret in its field with the query selected. */
export function openFind(view: EditorView, replacing: boolean, query?: string): boolean {
  view.dispatch({ effects: changeFind.of({ open: true, replacing, ...(query === undefined ? {} : { query }) }) });
  if (query !== undefined) select(view, view.state.field(findState).matches.find((match) => match.from >= view.state.selection.main.from) ?? view.state.field(findState).matches[0]);
  const field = fieldOf(view, "find");
  field?.focus();
  field?.select();
  return true;
}

export function closeFind(view: EditorView): boolean {
  if (!view.state.field(findState).open) return false;
  view.dispatch({ effects: changeFind.of({ open: false }) });
  view.focus();
  return true;
}

export const findNext = (view: EditorView) => step(view, true);
export const findPrevious = (view: EditorView) => step(view, false);

/** ⌘E: the selection becomes the query, so ⌘G finds its next occurrence. */
export function useSelection(view: EditorView): boolean {
  const { from, to } = view.state.selection.main;
  const text = view.state.sliceDoc(from, to).split("\n")[0] ?? "";
  if (text !== "") view.dispatch({ effects: changeFind.of({ query: text }) });
  return true;
}

function replaceCurrent(view: EditorView, text: string): void {
  if (view.state.readOnly) return;
  const matches = matchesOf(view.state);
  const current = matches[currentIndex(view.state, matches)];
  if (!current) {
    step(view, true);
    return;
  }
  view.dispatch({ changes: { from: current.from, to: current.to, insert: text }, userEvent: "input.replace", scrollIntoView: true });
  const after = current.from + text.length;
  const rest = matchesOf(view.state);
  select(view, rest.find((match) => match.from >= after) ?? rest[0]);
}

function replaceAll(view: EditorView, text: string): void {
  const matches = matchesOf(view.state);
  if (view.state.readOnly || matches.length === 0) return;
  view.dispatch({ changes: matches.map((match) => ({ from: match.from, to: match.to, insert: text })), userEvent: "input.replace.all" });
}

function countText(state: EditorState): string {
  const { matches } = state.field(findState);
  if (matches.length === 0) return state.field(findState).query === "" ? "" : "No matches";
  const current = currentIndex(state, matches);
  if (current >= 0) return `${current + 1} of ${matches.length}`;
  return matches.length === 1 ? "1 match" : `${matches.length} matches`;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { label?: string }, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  const { label, ...rest } = props;
  Object.assign(node, rest);
  if (label) node.setAttribute("aria-label", label);
  node.append(...children);
  return node;
}

/**
 * The find bar above the editor, in the shape of a Mac find bar: a search field with the match
 * count, previous and next, and Done, with a replace row under it for ⌥⌘F. Enter and ⇧Enter step
 * through matches from either field, Enter in the replace field replaces, and Esc closes the bar.
 */
function createPanel(view: EditorView): Panel {
  // Typing selects the first match at or after where the selection stood when the bar opened.
  let origin = view.state.selection.main.from;
  const find = element("input", { type: "search", name: "find", placeholder: "Find", label: "Find", spellcheck: false });
  const count = element("span", { className: "cm-find-count" });
  const previous = element("button", { type: "button", textContent: "‹", label: "Previous match", tabIndex: -1 });
  const next = element("button", { type: "button", textContent: "›", label: "Next match", tabIndex: -1 });
  const done = element("button", { type: "button", textContent: "Done", className: "cm-find-done" });
  const replace = element("input", { type: "text", name: "replace", placeholder: "Replace", label: "Replace with", spellcheck: false });
  const replaceOne = element("button", { type: "button", textContent: "Replace", label: "Replace" });
  const replaceEvery = element("button", { type: "button", textContent: "All", label: "Replace All" });
  const replaceRow = element("div", { className: "cm-find-row" }, replace, replaceOne, replaceEvery);
  const dom = element("div", { className: "cm-find" }, element("div", { className: "cm-find-row" }, find, count, previous, next, done), replaceRow);
  dom.setAttribute("role", "search");

  find.addEventListener("input", () => {
    view.dispatch({ effects: changeFind.of({ query: find.value }) });
    const { matches } = view.state.field(findState);
    select(view, matches.find((match) => match.from >= origin) ?? matches[0]);
  });
  previous.addEventListener("click", () => step(view, false));
  next.addEventListener("click", () => step(view, true));
  done.addEventListener("click", () => closeFind(view));
  replaceOne.addEventListener("click", () => replaceCurrent(view, replace.value));
  replaceEvery.addEventListener("click", () => replaceAll(view, replace.value));
  dom.addEventListener("keydown", (event) => {
    const command = event.metaKey && !event.ctrlKey;
    let handled = true;
    if (event.key === "Escape") closeFind(view);
    else if (event.key === "Enter" && event.target === replace && !event.shiftKey) replaceCurrent(view, replace.value);
    else if (event.key === "Enter") step(view, !event.shiftKey);
    else if (command && event.key.toLowerCase() === "g") step(view, !event.shiftKey);
    else if (command && event.key.toLowerCase() === "f") openFind(view, event.altKey);
    else handled = false;
    if (handled) event.preventDefault();
  });

  const sync = (state: EditorState) => {
    const value = state.field(findState);
    if (find.value !== value.query) find.value = value.query;
    count.textContent = countText(state);
    replaceRow.hidden = !value.replacing;
    for (const control of [replace, replaceOne, replaceEvery]) control.disabled = state.readOnly;
  };
  sync(view.state);
  return {
    dom,
    top: true,
    update(update: ViewUpdate) {
      sync(update.state);
      if (update.transactions.some((tr) => tr.effects.some((effect) => effect.is(changeFind) && effect.value.open))) origin = update.state.selection.main.from;
    },
  };
}

/** The find bar's state and match marks. Its keys are rows of the table in shortcuts.ts. */
export const findInNote = [findState, findMarks];
