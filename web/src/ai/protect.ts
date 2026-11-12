export type ProtectedKind = "number" | "date" | "url" | "code" | "name" | "requirement";

export interface ProtectedChange {
  kind: ProtectedKind;
  before: string;
  after: string | null;
}

const months = "Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?";
const days = "Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday";

/** Each kind in the order it claims text, so a number inside a date counts as the date. */
const finders: readonly (readonly [ProtectedKind, RegExp])[] = [
  ["code", /`[^`\n]+`/g],
  ["url", /https?:\/\/[^\s)>\]]+/g],
  ["date", new RegExp(String.raw`\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}/\d{1,2}(?:/\d{2,4})?\b|\b(?:${months})\.? \d{1,2}(?:st|nd|rd|th)?(?:,? \d{4})?\b|\b(?:${days})\b`, "gi")],
  ["requirement", /\b(?:must|shall|required)\b/gi],
  ["number", /\b\d+(?:[.,]\d+)*%?/g],
  ["name", /\b[A-Z][a-z]+(?: [A-Z][a-z]+)*/g],
];

/** Capitalized words that start sentences and name nothing. */
const plainWords = new Set(
  "the a an this that these those it its we i you they he she his her our your their in on at to for of and or but if so as by with from when while then there here what which who how why is are was were be been has have had do does did not no yes".split(" "),
);

const isName = (word: string) => !word.split(" ").every((part) => plainWords.has(part.toLowerCase()));

/** Every protected detail in `text`, with a claimed span blanked so a later kind cannot see inside it. */
function detailsIn(text: string): Map<ProtectedKind, string[]> {
  const found = new Map<ProtectedKind, string[]>();
  let rest = text;
  for (const [kind, pattern] of finders) {
    const matches = (rest.match(pattern) ?? []).filter((match) => kind !== "name" || isName(match));
    found.set(kind, matches);
    rest = rest.replace(pattern, (match) => " ".repeat(match.length));
  }
  return found;
}

/** `list` without one of each item in `other`, ignoring case, so friday and Friday are the same word. */
function without(list: readonly string[], other: readonly string[]): string[] {
  const left = other.map((item) => item.toLowerCase());
  return list.filter((item) => {
    const at = left.indexOf(item.toLowerCase());
    if (at < 0) return true;
    left.splice(at, 1);
    return false;
  });
}

/** What a hunk changes among the details a model must not touch unnoticed (SPEC "AI"). */
export function protectedChanges(base: string, insert: string): ProtectedChange[] {
  const [before, after] = [detailsIn(base), detailsIn(insert)];
  return finders.flatMap(([kind]) => {
    const removed = without(before.get(kind) ?? [], after.get(kind) ?? []);
    const added = without(after.get(kind) ?? [], before.get(kind) ?? []);
    const paired = removed.map((item, at) => ({ kind, before: item, after: added[at] ?? null }));
    return [...paired, ...added.slice(removed.length).map((item) => ({ kind, before: "", after: item }))];
  });
}

/** Details `insert` holds that the text it came from does not, for new text that changes nothing. New text starts sentences, so a capitalized word in it is no sign of a name. */
export function addedDetails(source: string, insert: string): ProtectedChange[] {
  const [held, written] = [detailsIn(source), detailsIn(insert)];
  return finders.filter(([kind]) => kind !== "name").flatMap(([kind]) => without(written.get(kind) ?? [], held.get(kind) ?? []).map((item) => ({ kind, before: "", after: item })));
}

/**
 * What a reply that pours text into a template changes (M18.6). `source` is everything the model
 * was given, the notes and the template. A detail of the notes that the reply lost is flagged, and
 * so is one that is in neither. The template's own date or number is not new, and its headings
 * are new capitals, not names.
 */
export function filledChanges(base: string, insert: string, source: string): ProtectedChange[] {
  const lost = protectedChanges(base, insert).filter(({ before }) => before !== "");
  return [...lost.map(({ kind, before }) => ({ kind, before, after: null })), ...addedDetails(source, insert)];
}

/** What a reply that reshapes text changes. A table's headers and a list's first words are new capitals, not new names, but a name it lost still counts. */
export function reshapedChanges(base: string, insert: string): ProtectedChange[] {
  return protectedChanges(base, insert).filter(({ kind, before }) => kind !== "name" || before !== "");
}

export interface Masked {
  text: string;
  passages: readonly string[];
}

/** A mark with no end runs to the end of the text, since leaving it open must not send what it was meant to keep. */
const passage = /<!-- margin:protect -->[\s\S]*?(?:<!-- \/margin:protect -->|$)/g;
const placeholder = (at: number) => `⟦margin-protected-${at}⟧`;

/** What goes out: each marked passage becomes a placeholder, so none of it reaches a provider. */
export function maskProtected(text: string): Masked {
  const passages: string[] = [];
  const masked = text.replace(passage, (match) => {
    passages.push(match);
    return placeholder(passages.length);
  });
  return { text: masked, passages };
}

/** For text that goes along with a run and never comes back, so it needs no placeholder to restore. */
export function withoutProtected(text: string): string {
  return text.replace(passage, "(protected)");
}

export function unmaskProtected(text: string, passages: readonly string[]): string {
  return passages.reduce((result, original, at) => result.replace(placeholder(at + 1), () => original), text);
}

/** Where the marked passages sit, so no hunk can touch one, whatever the reply did with its placeholder. */
export function protectedRanges(text: string): readonly { from: number; to: number }[] {
  return [...text.matchAll(passage)].map((match) => ({ from: match.index, to: match.index + match[0].length }));
}

/**
 * The range grown to hold every passage it overlaps, since a slice that starts inside one holds no
 * marker, and its text would go out as plain words.
 */
export function widenToPassages(doc: string, from: number, to: number): { from: number; to: number } {
  let [start, end] = [from, to];
  for (const range of protectedRanges(doc)) {
    if (range.from >= end || range.to <= start) continue;
    start = Math.min(start, range.from);
    end = Math.max(end, range.to);
  }
  return { from: start, to: end };
}

/** A run with nothing but placeholders has nothing to send. */
export function onlyProtected(text: string): boolean {
  return text.trim() !== "" && text.replace(/⟦margin-protected-\d+⟧/g, "").trim() === "";
}
