import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

/** A span of the note's text, in UTF-16 offsets as CodeMirror counts them. */
export interface Span {
  from: number;
  to: number;
}

interface Folded {
  text: string;
  /** For each UTF-16 unit of `text`, where its source character starts and ends. */
  starts: number[];
  ends: number[];
}

/** Lowercase, decomposed, combining marks dropped, so "Café" and "cafe" read the same. */
function fold(text: string): Folded {
  let folded = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  for (const char of text) {
    const end = at + char.length;
    const units = char.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    for (let k = 0; k < units.length; k += 1) {
      starts.push(at);
      ends.push(end);
    }
    // A combining mark on its own folds to nothing and belongs to the letter before it.
    if (units.length === 0 && ends.length > 0) ends[ends.length - 1] = end;
    folded += units;
    at = end;
  }
  return { text: folded, starts, ends };
}

const isWordUnit = (unit: string | undefined) => unit !== undefined && /[\p{L}\p{N}]/u.test(unit);

/**
 * Where the search terms occur in `text`: each term at the start of a word, ignoring case and
 * diacritics, as the native search matches them. Sorted, with overlaps dropped.
 */
export function findTerms(text: string, terms: readonly string[]): Span[] {
  // Folding a long note costs far more than searching it, and most opens carry no terms.
  if (!terms.some((term) => term.trim() !== "")) return [];
  const source = fold(text);
  const found: Span[] = [];
  for (const term of terms) {
    const needle = fold(term).text.trim();
    if (needle === "") continue;
    for (let at = source.text.indexOf(needle); at !== -1; at = source.text.indexOf(needle, at + 1)) {
      if (isWordUnit(source.text[at - 1])) continue;
      found.push({ from: source.starts[at] ?? 0, to: source.ends[at + needle.length - 1] ?? text.length });
    }
  }
  found.sort((a, b) => a.from - b.from || b.to - a.to);
  const kept: Span[] = [];
  for (const span of found) {
    const last = kept.at(-1);
    if (!last || span.from >= last.to) kept.push(span);
  }
  return kept;
}

/** Where `query` occurs anywhere in `text`, ignoring case and diacritics, without overlaps. */
export function findAll(text: string, query: string): Span[] {
  const needle = fold(query).text;
  if (needle === "") return [];
  const source = fold(text);
  const found: Span[] = [];
  for (let at = source.text.indexOf(needle); at !== -1; at = source.text.indexOf(needle, at + needle.length)) {
    found.push({ from: source.starts[at] ?? 0, to: source.ends[at + needle.length - 1] ?? text.length });
  }
  return found;
}

export const setSearchTerms = StateEffect.define<Span[]>();

const mark = Decoration.mark({ class: "cm-search-term" });

/** The search terms highlighted in the open note, kept in place as the text changes. */
export const searchTerms = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setSearchTerms)) return Decoration.set(effect.value.map((span) => mark.range(span.from, span.to)));
    }
    return marks.map(transaction.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});
