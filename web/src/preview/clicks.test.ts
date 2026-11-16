import { expect, test } from "vitest";
import { anchorId, placeInSource, taskToggle } from "./clicks";

test("a task item's box character is found after its marker, inside quotes and lists of any kind", () => {
  expect(taskToggle("- [ ] buy milk")).toEqual({ at: 3, insert: "x" });
  expect(taskToggle("  * [x] nested")).toEqual({ at: 5, insert: " " });
  expect(taskToggle("> > 12) [X] quoted twice")).toEqual({ at: 9, insert: " " });
  expect(taskToggle("+\t[ ] tab")).toEqual({ at: 3, insert: "x" });
});

test("a line that is not a task item has nothing to toggle", () => {
  expect([taskToggle("- [] empty"), taskToggle("text [ ] later"), taskToggle("-[ ] no space"), taskToggle("- [y] other"), taskToggle("")]).toEqual([undefined, undefined, undefined, undefined, undefined]);
});

test("a word double-clicked in the preview is placed in its block's own lines, at the same count of it as in the preview", () => {
  const note = "# Title\n\nAlpha beta **gamma** beta.\nSecond line, beta again.\n\nNext beta here.\n";
  const at = (text: string, from = 0): number => note.indexOf(text, from);
  // The block is the paragraph on lines 2 and 3, and the next block starts on line 5.
  expect(placeInSource(note, 2, 5, "gamma", 0)).toBe(at("gamma"));
  expect(placeInSource(note, 2, 5, "beta", 0)).toBe(at("beta"));
  expect(placeInSource(note, 2, 5, "beta", 1)).toBe(at("beta", at("gamma")));
  expect(placeInSource(note, 2, 5, "beta", 2)).toBe(at("beta again"));
  // More of it in the preview than in the source means the count is off, and the last one found is the nearest.
  expect(placeInSource(note, 2, 5, "beta", 9)).toBe(at("beta again"));
  // A word the block's lines do not hold, or no word, gives the block's first line. The next block's words are not the block's.
  expect(placeInSource(note, 2, 5, "Next", 0)).toBe(at("Alpha"));
  expect(placeInSource(note, 2, 5, "", 0)).toBe(at("Alpha"));
  expect(placeInSource(note, 2, 5, "zeta", 0)).toBe(at("Alpha"));
  // The last block runs to the end of the note.
  expect(placeInSource(note, 5, undefined, "here", 0)).toBe(at("here"));
  expect(placeInSource(note, 0, 2, "Title", 0)).toBe(2);
  // A line past the note's end gives the note's end.
  expect(placeInSource(note, 40, undefined, "beta", 0)).toBe(note.length);
});

// M6-P3-1: a percent sign that starts no escape is part of the id, as the heading's slug wrote it.
test("a link to a place in the note reads its id, decoded, and keeps a percent sign that starts no escape", () => {
  expect(anchorId("#caf%C3%A9")).toBe("café");
  expect(anchorId("#50%")).toBe("50%");
  expect(anchorId("#")).toBe("");
});
