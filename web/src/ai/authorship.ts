import { invertedEffects } from "@codemirror/commands";
import { Annotation, type EditorState, StateEffect, StateField, type Transaction } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import type { AuthorshipSource, AuthorshipSpan } from "../bridge/protocol";

export type Span = Omit<AuthorshipSpan, "quote">;

interface Authorship {
  spans: readonly Span[];
  shown: boolean;
  /** Once a note has spans it always saves them, so the record can empty out. */
  recorded: boolean;
}

/** Marks a change as accepted AI text, and says what wrote it. */
export const aiWritten = Annotation.define<AuthorshipSource>();
export const restoreAuthorship = StateEffect.define<readonly Span[]>();
export const showAuthorship = StateEffect.define<boolean>();

const same = (a: AuthorshipSource, b: AuthorshipSource) => a.kind === b.kind && a.provider === b.provider && a.model === b.model && a.at === b.at;

/** In order, with touching spans from one source as one. */
function tidy(spans: readonly Span[]): Span[] {
  const merged: Span[] = [];
  for (const span of [...spans].sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last?.to === span.from && same(last.source, span.source)) merged[merged.length - 1] = { ...last, to: span.to };
    else merged.push(span);
  }
  return merged;
}

/** Whether a change reaches into a span. Text beside AI's is not AI's, but text beside the user's retyping carries on from it. */
function touches({ from, to, source }: Span, changeFrom: number, changeTo: number): boolean {
  return (from < changeTo && to > changeFrom) || (source.kind === "you" && (changeFrom === to || changeTo === from));
}

/** What is left of a span after an edit, in the new document's positions. */
function remains(span: Span, changes: readonly { fromA: number; toA: number }[], tr: Transaction): Span[] {
  let parts: readonly (readonly [number, number])[] = [[span.from, span.to]];
  for (const { fromA, toA } of changes) {
    parts = parts.flatMap(([from, to]): (readonly [number, number])[] => (fromA >= to || toA <= from ? [[from, to]] : [[from, fromA], [toA, to]]));
  }
  return parts.map(([from, to]) => ({ ...span, from: tr.changes.mapPos(from, 1), to: tr.changes.mapPos(to, -1) })).filter(({ from, to }) => from < to);
}

/** Who wrote what a user's edit inserts. Undo and an edit outside Margin insert text nobody typed just now. */
function sourceOf(tr: Transaction): AuthorshipSource | null {
  if (tr.isUserEvent("input.paste")) return { kind: "unknown" };
  return tr.isUserEvent("input") ? { kind: "you" } : null;
}

function applied(spans: readonly Span[], tr: Transaction): Span[] {
  const written = tr.annotation(aiWritten);
  const typed = sourceOf(tr);
  const changes: { fromA: number; toA: number; fromB: number; toB: number }[] = [];
  tr.changes.iterChanges((fromA, toA, fromB, toB) => changes.push({ fromA, toA, fromB, toB }));
  const added = changes.flatMap(({ fromA, toA, fromB, toB }): Span[] => {
    if (fromB === toB) return [];
    if (written) return [{ from: fromB, to: toB, source: written }];
    return typed && spans.some((span) => touches(span, fromA, toA)) ? [{ from: fromB, to: toB, source: typed }] : [];
  });
  return tidy([...spans.flatMap((span) => remains(span, changes, tr)), ...added]);
}

const dim = Decoration.mark({ class: "cm-ai-text" });

export const authorship = StateField.define<Authorship>({
  create: () => ({ spans: [], shown: false, recorded: false }),
  update(value, tr) {
    const changed = tr.docChanged && (value.spans.length > 0 || tr.annotation(aiWritten) !== undefined);
    let next = changed ? { ...value, spans: applied(value.spans, tr), recorded: true } : value;
    for (const effect of tr.effects) {
      if (effect.is(restoreAuthorship)) next = { ...next, spans: effect.value, recorded: next.recorded || effect.value.length > 0 };
      if (effect.is(showAuthorship)) next = { ...next, shown: effect.value };
    }
    return next;
  },
  provide: (field) =>
    EditorView.decorations.compute([field], (state) => {
      const { spans, shown } = state.field(field);
      return shown ? Decoration.set(spans.filter(({ source }) => source.kind === "ai").map(({ from, to }) => dim.range(from, to))) : Decoration.none;
    }),
});

/**
 * Lets ⌘Z and ⇧⌘Z take back the spans an edit set with restoreAuthorship, as a section move does.
 * Only an edit that changed the text, so restoring a note's saved spans on open never joins the
 * history.
 */
export const authorshipHistory = invertedEffects.of((tr) =>
  tr.docChanged && tr.effects.some((effect) => effect.is(restoreAuthorship)) ? [restoreAuthorship.of(tr.startState.field(authorship).spans)] : [],
);

/** What a save writes beside the note. Undefined for a note that has never had a span. */
export function savedAuthorship(state: EditorState): AuthorshipSpan[] | undefined {
  const held = state.field(authorship, false);
  return held?.recorded ? held.spans.map((span) => ({ ...span, quote: state.sliceDoc(span.from, span.to) })) : undefined;
}

/** The copy of `quote` nearest `near` that no placed span holds. */
function nearest(doc: string, quote: string, near: number, placed: readonly Span[]): number | null {
  let best: number | null = null;
  for (let at = doc.indexOf(quote); at >= 0; at = doc.indexOf(quote, at + 1)) {
    const free = !placed.some(({ from, to }) => at < to && at + quote.length > from);
    if (free && (best === null || Math.abs(at - near) < Math.abs(best - near))) best = at;
  }
  return best;
}

/** Spans placed by their quotes. One whose text is gone drops, and the text around it reads as unknown. */
export function reanchor(spans: readonly AuthorshipSpan[], doc: string): Span[] {
  const placed: Span[] = [];
  for (const { from, quote, source } of spans) {
    const at = quote === "" ? null : nearest(doc, quote, from, placed);
    if (at !== null) placed.push({ from: at, to: at + quote.length, source });
  }
  return tidy(placed);
}
