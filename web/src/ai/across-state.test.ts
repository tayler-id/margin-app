import { describe, expect, test } from "vitest";
import { acceptedCount, acceptedSpans, acceptedText, acceptNote, around, choose, rejectNote, reviewOf } from "./across-state";

const base = "one two three four five\n";
const review = () => reviewOf("A.md", base, "d", "one dos three cuatro five\n");

describe("a note's review", () => {
  test("a reply becomes one hunk for each change, none chosen yet", () => {
    expect(review().hunks.map(({ id, from, to, insert, choice }) => [id, from, to, insert, choice])).toEqual([
      [1, 4, 7, "dos", "pending"],
      [2, 14, 18, "cuatro", "pending"],
    ]);
  });

  test("the reply's ending follows the note's, as in a proposal", () => {
    expect(reviewOf("A.md", base, "d", "one two three four five").hunks).toEqual([]);
  });

  test("a passage marked protected cannot change, whatever the reply says", () => {
    const marked = "<!-- margin:protect -->keep<!-- /margin:protect -->\nold line\n";
    const hunks = reviewOf("A.md", marked, "d", "<!-- margin:protect -->CHANGED<!-- /margin:protect -->\nnew line\n").hunks;
    expect(hunks.map(({ insert }) => insert)).toEqual(["new"]);
  });

  test("a placeholder the reply repeated never reaches the note", () => {
    expect(reviewOf("A.md", "one two\n", "d", "one ⟦margin-protected-1⟧\n").hunks).toEqual([]);
  });

  test("a hunk's neighbours say where it sits, within its own line", () => {
    const hunks = reviewOf("A.md", "first line\nAcme ships in May, and Acme support starts in June for everyone\nlast\n", "d", "first line\nApex ships in May, and Apex support starts in June for everyone\nlast\n").hunks;
    expect(hunks.map((hunk) => around("first line\nAcme ships in May, and Acme support starts in June for everyone\nlast\n", hunk))).toEqual([
      { before: "", after: " ships in May, and Acme suppor…" },
      { before: "Acme ships in May, and ", after: " support starts in June for ev…" },
    ]);
  });

  test("a long line is cut each side of a hunk", () => {
    const line = "one two three four five six seven eight nine ten Acme eleven";
    expect(around(line, { from: 49, to: 53 })).toEqual({ before: "…five six seven eight nine ten ", after: " eleven" });
  });

  test("nothing chosen changes nothing", () => {
    expect(acceptedText(review())).toBe(base);
  });

  test("an accepted hunk lands, and a rejected one does not", () => {
    const chosen = choose(choose(review(), 1, "accepted"), 2, "rejected");
    expect(acceptedText(chosen)).toBe("one dos three four five\n");
  });

  test("every accepted hunk lands, later ones in the right place", () => {
    expect(acceptedText(choose(choose(review(), 2, "accepted"), 1, "accepted"))).toBe("one dos three cuatro five\n");
  });

  test("Accept Note takes every hunk with nothing flagged", () => {
    expect(acceptedText(acceptNote(review()))).toBe("one dos three cuatro five\n");
  });

  test("Accept Note leaves a flagged hunk for the user, and keeps a choice already made", () => {
    const flagged = reviewOf("A.md", "Ship 42 units today\n", "d", "Ship 43 units now\n");
    expect(flagged.hunks.map(({ flags }) => flags.length)).toEqual([1, 0]);
    expect(acceptNote(flagged).hunks.map(({ choice }) => choice)).toEqual(["pending", "accepted"]);
    expect(acceptNote(choose(review(), 1, "rejected")).hunks.map(({ choice }) => choice)).toEqual(["rejected", "accepted"]);
  });

  // A rename across notes changes a name in every hunk, and flagging what the user asked for would make them accept each by hand.
  test("a detail the user named in the ask needs no second look", () => {
    const asked = reviewOf("A.md", "Acme ships 42\n", "d", "Apex ships 42\n", "Rename Acme to Apex");
    expect(asked.hunks.map(({ flags }) => flags.length)).toEqual([0]);
  });

  test("a detail changed beyond the ask is still flagged", () => {
    const beyond = reviewOf("A.md", "Acme ships 42\n", "d", "Apex ships 43\n", "Rename Acme to Apex");
    expect(beyond.hunks.map(({ flags }) => flags.map(({ kind }) => kind))).toEqual([[], ["number"]]);
  });

  test("a new detail the ask did not name is still flagged", () => {
    expect(reviewOf("A.md", "Acme ships\n", "d", "Zeta ships\n", "Rename Acme").hunks.map(({ flags }) => flags.length)).toEqual([1]);
  });

  test("Reject Note drops them all", () => {
    expect(acceptedText(rejectNote(acceptNote(review())))).toBe(base);
  });

  test("a choice leaves the other notes' hunks and the review it came from alone", () => {
    const first = review();
    choose(first, 1, "accepted");
    expect(first.hunks[0]?.choice).toBe("pending");
  });

  test("the count adds up across notes", () => {
    expect(acceptedCount([acceptNote(review()), choose(review(), 1, "accepted"), review()])).toBe(3);
  });

  test("a span names where accepted text sits in the new text", () => {
    expect(acceptedSpans(choose(choose(review(), 1, "accepted"), 2, "accepted"))).toEqual([
      { from: 4, to: 7, quote: "dos" },
      { from: 14, to: 20, quote: "cuatro" },
    ]);
  });

  test("a longer change moves the spans after it", () => {
    expect(acceptedSpans(acceptNote(reviewOf("A.md", "a two b four\n", "d", "a three b cuatro\n")))).toEqual([
      { from: 2, to: 7, quote: "three" },
      { from: 10, to: 16, quote: "cuatro" },
    ]);
  });

  test("a rejected hunk before a span does not move it", () => {
    expect(acceptedSpans(choose(choose(review(), 1, "rejected"), 2, "accepted"))).toEqual([{ from: 14, to: 20, quote: "cuatro" }]);
  });

  test("a hunk that only deletes has no span", () => {
    expect(acceptedSpans(acceptNote(reviewOf("A.md", "one two three\n", "d", "one three\n")))).toEqual([]);
  });
});
