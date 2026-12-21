import { expect, test } from "vitest";
import { diffHunks } from "./diff";

const apply = (base: string, proposed: string) => {
  let text = base;
  for (const { from, to, insert } of [...diffHunks(base, proposed)].reverse()) text = text.slice(0, from) + insert + text.slice(to);
  return text;
};

for (const [name, base, proposed, hunks] of [
  ["no change", "The same note", "The same note", []],
  ["one word", "teh note", "the note", [{ from: 0, to: 3, insert: "the" }]],
  ["a word added", "a note", "a short note", [{ from: 2, to: 2, insert: "short " }]],
  ["a word removed", "a short note", "a note", [{ from: 2, to: 8, insert: "" }]],
  ["two separate changes", "one two three four", "1 two three 4", [{ from: 0, to: 3, insert: "1" }, { from: 14, to: 18, insert: "4" }]],
  ["two neighbors in one hunk", "one two three", "uno dos three", [{ from: 0, to: 7, insert: "uno dos" }]],
  ["punctuation alone", "Hello world", "Hello, world.", [{ from: 5, to: 5, insert: "," }, { from: 11, to: 11, insert: "." }]],
  ["everything", "aaa", "bbb", [{ from: 0, to: 3, insert: "bbb" }]],
  ["from nothing", "", "new", [{ from: 0, to: 0, insert: "new" }]],
  ["to nothing", "old", "", [{ from: 0, to: 3, insert: "" }]],
] as const) {
  test(`${name} gives word-level hunks`, () => {
    expect(diffHunks(base, proposed)).toEqual(hunks);
  });
}

test("applying every hunk gives the proposal, for accents, emoji and lines", () => {
  for (const [base, proposed] of [
    ["café crème", "café au lait"],
    ["a 📝 note", "a 📝 short note"],
    ["line one\nline two\n", "line one\nline 2\nline three\n"],
    ["- [ ] task\n- [x] done\n", "- [ ] Task\n- [x] Done\n"],
  ] as const) {
    expect(apply(base, proposed)).toBe(proposed);
  }
});

test("a text too long to compare word by word is one hunk, and still applies", () => {
  const base = Array.from({ length: 5000 }, (_, at) => `word${at}`).join(" ");
  const proposed = Array.from({ length: 5000 }, (_, at) => `term${at}`).join(" ");
  expect(diffHunks(base, proposed)).toEqual([{ from: 0, to: base.length, insert: proposed }]);
});

test("a shared start and end stay out of the comparison, so a long note with one change is one small hunk", () => {
  const words = Array.from({ length: 5000 }, (_, at) => `word${at}`);
  const base = words.join(" ");
  const proposed = [...words.slice(0, 2500), "changed", ...words.slice(2501)].join(" ");
  const hunks = diffHunks(base, proposed);
  expect(hunks).toHaveLength(1);
  expect(hunks[0]?.insert).toBe("changed");
  expect(apply(base, proposed)).toBe(proposed);
});
