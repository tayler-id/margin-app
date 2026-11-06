import { diffHunks } from "./diff";
import { type ProtectedChange, protectedChanges, protectedRanges } from "./protect";

export type HunkChoice = "pending" | "accepted" | "rejected";

export interface AcrossHunk {
  id: number;
  from: number;
  to: number;
  insert: string;
  choice: HunkChoice;
  flags: readonly ProtectedChange[];
}

/** One note in a change across notes. */
export interface AcrossReview {
  id: string;
  base: string;
  digest: string;
  hunks: readonly AcrossHunk[];
}

/** How much of a hunk's line shows each side of it. */
const reach = 30;

/** The words either side of a hunk, on its own line, so two like changes can be told apart. */
export function around(base: string, { from, to }: Pick<AcrossHunk, "from" | "to">): { before: string; after: string } {
  const start = base.lastIndexOf("\n", from - 1) + 1;
  const newline = base.indexOf("\n", to);
  const end = newline < 0 ? base.length : newline;
  const before = base.slice(Math.max(start, from - reach), from);
  const after = base.slice(to, Math.min(end, to + reach));
  return { before: from - start > reach ? `…${before.trimStart()}` : before, after: end - to > reach ? `${after}…` : after };
}

/** The note's reply as hunks to choose from. A model drops or adds a final newline as it likes, so the note's ending stays. */
export function reviewOf(id: string, base: string, digest: string, reply: string, ask = ""): AcrossReview {
  const asked = ask.toLowerCase();
  const named = (detail: string | null) => detail === null || asked.includes(detail.toLowerCase());
  const guarded = protectedRanges(base);
  // A placeholder the reply repeated must never reach the note, and a marked passage never changes.
  const hunks = diffHunks(base, reply.trimEnd() + base.slice(base.trimEnd().length)).filter(({ from, to, insert }) => !guarded.some((range) => from <= range.to && to >= range.from) && !insert.includes("⟦margin-protected-"));
  return { id, base, digest, hunks: hunks.map(({ from, to, insert }, at) => ({ id: at + 1, from, to, insert, choice: "pending", flags: protectedChanges(base.slice(from, to), insert).filter(({ before, after }) => !(named(before) && named(after))) })) };
}

const withChoices = (review: AcrossReview, next: (hunk: AcrossHunk) => HunkChoice): AcrossReview => ({ ...review, hunks: review.hunks.map((hunk) => ({ ...hunk, choice: next(hunk) })) });

export function choose(review: AcrossReview, hunk: number, choice: HunkChoice): AcrossReview {
  return withChoices(review, (candidate) => (candidate.id === hunk ? choice : candidate.choice));
}

/** Accepts every hunk still open that changes no protected detail, as Accept All does. Flagged hunks wait for the user. */
export function acceptNote(review: AcrossReview): AcrossReview {
  return withChoices(review, ({ choice, flags }) => (choice === "pending" && flags.length === 0 ? "accepted" : choice));
}

export function rejectNote(review: AcrossReview): AcrossReview {
  return withChoices(review, () => "rejected");
}

/** Where each accepted hunk's new text sits in the note's new text. */
export function acceptedSpans({ hunks }: AcrossReview): readonly { from: number; to: number; quote: string }[] {
  let shift = 0;
  const spans: { from: number; to: number; quote: string }[] = [];
  for (const { from, to, insert, choice } of hunks) {
    if (choice !== "accepted") continue;
    if (insert !== "") spans.push({ from: from + shift, to: from + shift + insert.length, quote: insert });
    shift += insert.length - (to - from);
  }
  return spans;
}

/** The note with its accepted hunks applied. */
export function acceptedText({ base, hunks }: AcrossReview): string {
  let text = "";
  let at = 0;
  for (const { from, to, insert, choice } of hunks) {
    if (choice !== "accepted") continue;
    text += base.slice(at, from) + insert;
    at = to;
  }
  return text + base.slice(at);
}

export const acceptedCount = (reviews: readonly AcrossReview[]) => reviews.reduce((sum, review) => sum + review.hunks.filter(({ choice }) => choice === "accepted").length, 0);
