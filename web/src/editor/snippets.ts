import { type CompletionContext, type CompletionResult, startCompletion } from "@codemirror/autocomplete";
import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type ChangeDesc, EditorSelection, EditorState, type Extension, Facet, type SelectionRange, StateEffect, StateField } from "@codemirror/state";
import { type Command, Decoration, type DecorationSet, EditorView } from "@codemirror/view";
import { builtinSnippets, type Snippet, type SnippetScope, triggered } from "../snippets/builtin";
import { shortFormAt } from "../snippets/prose";
import { continuationPrefix, expandSnippet, type Stop, type StopRange } from "../snippets/expand";
import type { SnippetPart, VariableName } from "../snippets/parse";
import { inside, notProse } from "./wikilinks";

export type SnippetValues = Readonly<Record<VariableName, string>>;

/** What the page gives the snippet engine: the snippets Tab can expand, and what the variables print. */
export interface SnippetHost {
  list(): readonly Snippet[];
  values(): SnippetValues;
  /** The clipboard's text, which only native can read outside a paste. Without it `$CLIPBOARD` prints what `values` gives. */
  clipboard?(): Promise<string>;
  /** Told when a snippet that waited for the clipboard was not put in, because the note changed first. */
  dropped?(): void;
}

const host = Facet.define<SnippetHost, SnippetHost>({
  combine: (hosts) => hosts[0] ?? { list: () => builtinSnippets, values: () => ({ TITLE: "", DATE: "", TIME: "", CLIPBOARD: "" }) },
});

/** A snippet whose fields Tab still steps through. Its stops are in note offsets, and `active` is the one the caret is in. */
interface Session {
  readonly stops: readonly Stop[];
  readonly active: number;
}

const begin = StateEffect.define<Session>();
const moveTo = StateEffect.define<number>();
const leave = StateEffect.define<null>();

/** A stop grows with what is typed at either edge of it. */
function mapped(value: Session, changes: ChangeDesc): Session {
  return { ...value, stops: value.stops.map((stop) => ({ ...stop, ranges: stop.ranges.map(({ from, to }) => ({ from: changes.mapPos(from, -1), to: changes.mapPos(to, 1) })) })) };
}

const rangeAround = (ranges: readonly StopRange[], from: number, to: number): StopRange | undefined => ranges.find((range) => range.from <= from && to <= range.to);

function holds(value: Session, selection: SelectionRange): boolean {
  return rangeAround(value.stops[value.active]?.ranges ?? [], selection.from, selection.to) !== undefined;
}

/**
 * Whether a change rewrote everything from the first stop to the last. An undo that does so took
 * the snippet back out, and the stops would otherwise all map onto the trigger it puts back.
 */
function takenOut(value: Session, changes: ChangeDesc): boolean {
  const ranges = value.stops.flatMap((stop) => stop.ranges);
  const from = Math.min(...ranges.map((range) => range.from));
  const to = Math.max(...ranges.map((range) => range.to));
  const rewrites: boolean[] = [];
  changes.iterChangedRanges((changedFrom, changedTo) => rewrites.push(changedFrom <= from && to <= changedTo));
  return rewrites.includes(true);
}

const fieldMark = Decoration.mark({ class: "cm-snippet-field" });

function marks(value: Session): DecorationSet {
  const ranges = value.stops.flatMap((stop) => stop.ranges.filter(({ from, to }) => from < to).map(({ from, to }) => fieldMark.range(from, to)));
  return Decoration.set(ranges, true);
}

const session = StateField.define<Session | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(begin)) return effect.value;
      if (effect.is(leave)) return null;
      if (effect.is(moveTo)) return value && { ...value, active: effect.value };
    }
    if (value === null) return null;
    if (tr.isUserEvent("undo") && takenOut(value, tr.changes)) return null;
    const next = tr.docChanged ? mapped(value, tr.changes) : value;
    return tr.selection && !holds(next, tr.newSelection.main) ? null : next;
  },
  provide: (field) => EditorView.decorations.from(field, (value) => (value ? marks(value) : Decoration.none)),
});

/**
 * Linked fields. A change inside one copy of the active field goes to its other copies in the same
 * transaction, so one undo takes it back everywhere. A change that reaches outside one copy is left
 * as it was made, which is how an undo of linked typing arrives. Copies that touch are not linked,
 * since a change to one would land inside the other. A snippet with fields put into a copy is not
 * copied either.
 */
const mirror = EditorState.transactionFilter.of((tr) => {
  const value = tr.startState.field(session, false);
  if (!value || !tr.docChanged) return tr;
  // A snippet with fields takes over from this one, so the copies could not follow what happens in it next.
  if (tr.effects.some((effect) => effect.is(begin))) return tr;
  const ranges = value.stops[value.active]?.ranges ?? [];
  if (ranges.length < 2) return tr;
  const touched: (StopRange | undefined)[] = [];
  tr.changes.iterChangedRanges((from, to) => touched.push(rangeAround(ranges, from, to)));
  const [source] = touched;
  if (source === undefined || touched.some((range) => range !== source)) return tr;
  const others = ranges.filter((range) => range !== source);
  if (others.some((range) => range.from <= source.to && source.from <= range.to)) return tr;
  const text = tr.newDoc.sliceString(tr.changes.mapPos(source.from, -1), tr.changes.mapPos(source.to, 1));
  return [tr, { changes: others.map(({ from, to }) => ({ from, to, insert: text })) }];
});

/** The snippet engine (M18.2). Without it no trigger expands and no field is live. */
export function snippets(config: SnippetHost): Extension {
  return [host.of(config), session, mirror];
}

export function snippetActive(state: EditorState): boolean {
  return (state.field(session, false) ?? null) !== null;
}

/** Opens the list of choices when the field the caret came to has some. */
function offer(view: EditorView): void {
  const value = view.state.field(session, false);
  if (value?.stops[value.active]?.choices) startCompletion(view);
}

/**
 * Puts a snippet over `from` to `to` in one step of undo, and selects its first field. The fields
 * stay live for Tab while the snippet has more than its last stop.
 */
export function insertSnippet(view: EditorView, parts: readonly SnippetPart[], from: number, to: number, values: SnippetValues): void {
  const { state } = view;
  const line = state.doc.lineAt(from);
  const { text, stops } = expandSnippet(parts, values, continuationPrefix(state.sliceDoc(line.from, from)));
  const placed = stops.map((stop) => ({ ...stop, ranges: stop.ranges.map((range) => ({ from: from + range.from, to: from + range.to })) }));
  const first = placed[0]?.ranges[0] ?? { from: from + text.length, to: from + text.length };
  const live = placed.length > 1 && state.field(session, false) !== undefined;
  view.dispatch(
    state.update({
      changes: { from, to, insert: text },
      selection: EditorSelection.range(first.from, first.to),
      effects: live ? [begin.of({ stops: placed, active: 0 })] : [],
      annotations: isolateHistory.of("full"),
      scrollIntoView: true,
      userEvent: "input.snippet",
    }),
  );
  if (live) offer(view);
}

function step(by: 1 | -1): Command {
  return (view) => {
    const value = view.state.field(session, false);
    if (!value) return false;
    const to = value.active + by;
    const range = value.stops[to]?.ranges[0];
    // ⇧Tab on the first field keeps the key, so it does not go on to unnest a list item.
    if (!range) return true;
    const last = to === value.stops.length - 1;
    view.dispatch(view.state.update({ selection: EditorSelection.range(range.from, range.to), effects: last ? leave.of(null) : moveTo.of(to), scrollIntoView: true, userEvent: "select" }));
    if (!last) offer(view);
    return true;
  };
}

/** Tab in a live snippet. The last stop is where the caret ends, so reaching it ends the snippet. */
export const nextField = step(1);
export const prevField = step(-1);

/** Esc in a live snippet. The text stays, and Tab goes back to what it does outside one. */
export const leaveSnippet: Command = (view) => {
  if (!snippetActive(view.state)) return false;
  view.dispatch(view.state.update({ effects: leave.of(null) }));
  return true;
};

/** Where the caret is, as a snippet's scope sees it. Null in code a snippet has no name for, on a fence's own lines, in front matter and in math. */
export function scopeAt(state: EditorState, pos: number): SnippetScope | null {
  const node = (ensureSyntaxTree(state, pos, 200) ?? syntaxTree(state)).resolveInner(pos, -1);
  if (node.name === "CodeText" && node.parent?.name === "FencedCode") {
    const info = node.parent.getChild("CodeInfo");
    const language = info ? state.sliceDoc(info.from, info.to).trim().split(/\s+/)[0]?.toLowerCase() : undefined;
    return language ? { fence: language } : null;
  }
  return inside(state, pos, notProse) ? null : "prose";
}

/** The snippet Tab would expand at the caret, and where its trigger starts. */
export function triggerAt(state: EditorState): { snippet: Snippet; from: number } | null {
  const { main } = state.selection;
  if (state.field(session, false) === undefined || !main.empty) return null;
  const line = state.doc.lineAt(main.head);
  const before = state.sliceDoc(line.from, main.head);
  // Margin's own short forms come first, so a snippet of the user's with the same trigger wins.
  const own = shortFormAt(before, line.number === 1);
  const candidates = [...(own ? [own] : []), ...state.facet(host).list().filter(({ trigger }) => trigger !== "" && before.endsWith(trigger))];
  if (candidates.length === 0) return null;
  const scope = scopeAt(state, main.head);
  const snippet = scope && triggered(candidates, before, scope);
  return snippet ? { snippet, from: main.head - snippet.trigger.length } : null;
}

/**
 * Puts a snippet in with the host's values. One that prints `$CLIPBOARD` waits for native's answer
 * first, and goes in only if the note's text did not change while it waited. Its positions would
 * be stale otherwise, so it is dropped and the host is told.
 */
export function putSnippet(view: EditorView, parts: readonly SnippetPart[], from: number, to: number): void {
  const config = view.state.facet(host);
  const read = config.clipboard?.bind(config);
  if (!read || !parts.some((part) => part.kind === "variable" && part.name === "CLIPBOARD")) {
    insertSnippet(view, parts, from, to, config.values());
    return;
  }
  const { doc } = view.state;
  void read()
    .catch(() => "")
    .then((text) => {
      if (view.state.doc === doc) insertSnippet(view, parts, from, to, { ...config.values(), CLIPBOARD: text });
      else config.dropped?.();
    });
}

/** Tab after a trigger. The snippet takes the trigger's place. */
export const expandTrigger: Command = (view) => {
  const found = triggerAt(view.state);
  if (!found) return false;
  putSnippet(view, found.snippet.parts, found.from, view.state.selection.main.head);
  return true;
};

/**
 * The choices of the field the caret is in, for the completion list. While the field holds one of
 * them, or nothing, the list shows all of them. Once the user types, it shows those that start
 * with what they typed.
 */
export function choiceSource(context: CompletionContext): CompletionResult | null {
  const value = context.state.field(session, false);
  const stop = value?.stops[value.active];
  const { main } = context.state.selection;
  const range = stop && rangeAround(stop.ranges, main.from, main.to);
  if (!stop?.choices || !range) return null;
  const held = context.state.sliceDoc(range.from, range.to);
  const typed = held.toLowerCase();
  const choices = held === "" || stop.choices.includes(held) ? stop.choices : stop.choices.filter((choice) => choice.toLowerCase().startsWith(typed));
  if (choices.length === 0) return null;
  return { from: range.from, to: range.to, filter: false, options: choices.map((label) => ({ label })) };
}
