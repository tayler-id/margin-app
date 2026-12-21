import { type ChangeSet, EditorSelection, type EditorState, StateEffect, StateField, type Text } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, getPanel, type Panel, showPanel, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { findAll, type Span } from "./highlight";
import { escapePattern, expand, patternMatches, spanOf } from "./pattern";

interface FindState {
  open: boolean;
  replacing: boolean;
  query: string;
  /** The query is a pattern (M24.19). */
  regex: boolean;
  /** Every match of the query while the bar is open. */
  matches: Span[];
  /** The query is a pattern that does not compile. */
  invalid: boolean;
}

const changeFind = StateEffect.define<Partial<Pick<FindState, "open" | "replacing" | "query" | "regex">>>();

/** The query's matches, as text or as a pattern, and whether the pattern failed to compile. */
function search(text: string, { query, regex }: Pick<FindState, "query" | "regex">): Pick<FindState, "matches" | "invalid"> {
  if (!regex) return { matches: findAll(text, query), invalid: false };
  const found = patternMatches(text, query);
  return { matches: found?.map(spanOf) ?? [], invalid: found === null };
}

/**
 * The matches after `changes`, found again only on the whole lines the changes touched, so typing
 * with the bar open does not search the whole note again (M7-P2-4). A query from the bar's one-line
 * field cannot span lines, so a match on an untouched line only moves.
 */
export function remapped(matches: readonly Span[], changes: ChangeSet, doc: Text, query: string, find: (text: string, query: string) => Span[] = findAll): Span[] {
  const touched: { from: number; to: number }[] = [];
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    const from = doc.lineAt(fromB).from;
    const to = doc.lineAt(toB).to;
    const last = touched.at(-1);
    if (last && from <= last.to + 1) last.to = Math.max(last.to, to);
    else touched.push({ from, to });
  });
  const kept = matches
    .map((match) => ({ from: changes.mapPos(match.from, 1), to: changes.mapPos(match.to, -1) }))
    .filter((match) => !touched.some(({ from, to }) => match.from <= to && match.to >= from));
  const found = touched.flatMap(({ from, to }) => find(doc.sliceString(from, to), query).map((match) => ({ from: match.from + from, to: match.to + from })));
  return [...kept, ...found].sort((one, other) => one.from - other.from);
}

const findState = StateField.define<FindState>({
  create: () => ({ open: false, replacing: false, query: "", regex: false, matches: [], invalid: false }),
  update(value, transaction) {
    let next = value;
    for (const effect of transaction.effects) if (effect.is(changeFind)) next = { ...next, ...effect.value };
    if (!next.open) return next.matches.length > 0 ? { ...next, matches: [] } : next;
    if (next === value && transaction.docChanged && !next.regex) return { ...next, matches: remapped(next.matches, transaction.changes, transaction.state.doc, next.query) };
    if (next !== value || transaction.docChanged) return { ...next, ...search(transaction.state.doc.toString(), next) };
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
  return find.open ? find.matches : search(state.doc.toString(), find).matches;
}

/** The first match that starts at `pos` or after it, found by halves, since the matches are in order. */
function firstFrom(matches: readonly Span[], pos: number): number {
  let low = 0;
  let high = matches.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((matches[middle]?.from ?? 0) < pos) low = middle + 1;
    else high = middle;
  }
  return low;
}

function currentIndex(state: EditorState, matches: readonly Span[]): number {
  const { from, to } = state.selection.main;
  const at = firstFrom(matches, from);
  return matches[at]?.from === from && matches[at]?.to === to ? at : -1;
}

const matchMark = Decoration.mark({ class: "cm-find-match" });
const currentMark = Decoration.mark({ class: "cm-find-match cm-find-current" });

/** The marks for the matches in the editor's viewport alone, so a note with a million matches marks only what it draws. */
function marksIn(view: EditorView): DecorationSet {
  const { matches } = view.state.field(findState);
  const current = currentIndex(view.state, matches);
  const { from, to } = view.viewport;
  const marks = [];
  for (let at = firstFrom(matches, from); at < matches.length && (matches[at]?.from ?? to) < to; at += 1) {
    const match = matches[at];
    if (match) marks.push((at === current ? currentMark : matchMark).range(match.from, match.to));
  }
  return Decoration.set(marks);
}

const findMarks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = marksIn(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.viewportChanged || update.startState.field(findState) !== update.state.field(findState)) this.decorations = marksIn(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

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

/** ⌘E: the selection becomes the query, escaped when it is a pattern, so ⌘G finds its next occurrence. */
export function useSelection(view: EditorView): boolean {
  const { from, to } = view.state.selection.main;
  const text = view.state.sliceDoc(from, to).split("\n")[0] ?? "";
  if (text !== "") view.dispatch({ effects: changeFind.of({ query: view.state.field(findState).regex ? escapePattern(text) : text }) });
  return true;
}

/** ⌥⌘R: the query becomes a pattern or text again, and the bar opens with the caret in its field on the first match from the caret. */
export function togglePattern(view: EditorView): boolean {
  const { open, replacing, query, regex } = view.state.field(findState);
  view.dispatch({ effects: changeFind.of({ regex: !regex }) });
  return openFind(view, open && replacing, query);
}

/** Each match with its replacement, which a pattern expands from that match. */
function replacements(state: EditorState, text: string): (Span & { insert: string })[] {
  const find = state.field(findState);
  if (!find.regex) return matchesOf(state).map((match) => ({ ...match, insert: text }));
  return (patternMatches(state.doc.toString(), find.query) ?? []).map((match) => ({ ...spanOf(match), insert: expand(text, match) }));
}

function replaceCurrent(view: EditorView, text: string): void {
  if (view.state.readOnly) return;
  const changes = replacements(view.state, text);
  const current = changes[currentIndex(view.state, changes)];
  if (!current) {
    step(view, true);
    return;
  }
  view.dispatch({ changes: current, userEvent: "input.replace", scrollIntoView: true });
  const after = current.from + current.insert.length;
  const rest = matchesOf(view.state);
  select(view, rest.find((match) => match.from >= after) ?? rest[0]);
}

function replaceAll(view: EditorView, text: string): void {
  const changes = replacements(view.state, text);
  if (view.state.readOnly || changes.length === 0) return;
  view.dispatch({ changes, userEvent: "input.replace.all" });
}

function countText(state: EditorState): string {
  const { matches, query, invalid } = state.field(findState);
  if (invalid) return "Invalid pattern";
  if (matches.length === 0) return query === "" ? "" : "No matches";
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
 * count, a toggle that reads the query as a pattern, previous and next, and Done, with a replace
 * row under it for ⌥⌘F. Enter and ⇧Enter step through matches from either field, Enter in the
 * replace field replaces, and Esc closes the bar.
 */
function createPanel(view: EditorView): Panel {
  // Typing selects the first match at or after where the selection stood when the bar opened.
  let origin = view.state.selection.main.from;
  const find = element("input", { type: "search", name: "find", placeholder: "Find", label: "Find", spellcheck: false });
  const count = element("span", { className: "cm-find-count" });
  const pattern = element("button", { type: "button", textContent: ".*", label: "Regular expression", className: "cm-find-pattern" });
  const previous = element("button", { type: "button", textContent: "‹", label: "Previous match", tabIndex: -1 });
  const next = element("button", { type: "button", textContent: "›", label: "Next match", tabIndex: -1 });
  const done = element("button", { type: "button", textContent: "Done", className: "cm-find-done" });
  const replace = element("input", { type: "text", name: "replace", placeholder: "Replace", label: "Replace with", spellcheck: false });
  const replaceOne = element("button", { type: "button", textContent: "Replace", label: "Replace" });
  const replaceEvery = element("button", { type: "button", textContent: "All", label: "Replace All" });
  const replaceRow = element("div", { className: "cm-find-row" }, replace, replaceOne, replaceEvery);
  const dom = element("div", { className: "cm-find" }, element("div", { className: "cm-find-row" }, find, count, pattern, previous, next, done), replaceRow);
  dom.setAttribute("role", "search");

  const retarget = () => {
    const { matches } = view.state.field(findState);
    select(view, matches.find((match) => match.from >= origin) ?? matches[0]);
  };
  find.addEventListener("input", () => {
    view.dispatch({ effects: changeFind.of({ query: find.value }) });
    retarget();
  });
  pattern.addEventListener("click", () => {
    view.dispatch({ effects: changeFind.of({ regex: !view.state.field(findState).regex }) });
    retarget();
    find.focus();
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
    else if (command && event.altKey && event.key.toLowerCase() === "r") togglePattern(view);
    else handled = false;
    if (handled) event.preventDefault();
  });

  const sync = (state: EditorState) => {
    const value = state.field(findState);
    if (find.value !== value.query) find.value = value.query;
    count.textContent = countText(state);
    pattern.setAttribute("aria-pressed", String(value.regex));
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
