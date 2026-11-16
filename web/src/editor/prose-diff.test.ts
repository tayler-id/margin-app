import { expect, test } from "vitest";
import { blocksOf, compareVersions, wordDiff } from "./prose-diff";

// M24.54: a note against an older version, block by block and word by word, with a moved block or section shown as moved.

test("a note's blocks are its paragraphs and headings, with a fenced block whole and blank lines between them left out", () => {
  expect(blocksOf("# Pier\nIntro line one\nline two\n\n```\na\n\nb\n```\n\n\n- one\n- two\n").map((block) => block.text)).toEqual(["# Pier", "Intro line one\nline two", "```\na\n\nb\n```", "- one\n- two"]);
  expect(blocksOf("Alpha\n\nBeta").map((block) => [block.from, block.to])).toEqual([[0, 5], [7, 11]]);
});

test("a word diff keeps the words both share and marks what went and came, with a lone space between two changes joined to them", () => {
  expect(wordDiff("The pier opens at nine.", "The old pier opens at ten.")).toEqual([
    { kind: "same", text: "The " },
    { kind: "added", text: "old " },
    { kind: "same", text: "pier opens at " },
    { kind: "removed", text: "nine" },
    { kind: "added", text: "ten" },
    { kind: "same", text: "." },
  ]);
  expect(wordDiff("red blue green", "one two three")).toEqual([
    { kind: "removed", text: "red blue green" },
    { kind: "added", text: "one two three" },
  ]);
});

const before = ["# Harbour", "The harbour opens at nine every day of the week.", "## Pricing", "Tickets cost five pounds.", "## Hours", "Open from nine until six, closed on Christmas Day and Boxing Day.", "Old line."].join("\n\n");

test("an unchanged note is all the same, and an edited paragraph is changed in place with its words marked", () => {
  expect(compareVersions(before, before).counts).toEqual({ changed: 0, added: 0, removed: 0, moved: 0 });
  const edited = before.replace("opens at nine", "opens at ten");
  const { rows, counts } = compareVersions(before, edited);
  expect(counts).toEqual({ changed: 1, added: 0, removed: 0, moved: 0 });
  expect(rows.map((row) => row.kind)).toEqual(["same", "changed", "same", "same", "same", "same", "same"]);
  expect(rows[1]?.pieces).toEqual([
    { kind: "same", text: "The harbour opens at " },
    { kind: "removed", text: "nine" },
    { kind: "added", text: "ten" },
    { kind: "same", text: " every day of the week." },
  ]);
});

test("the lighter of two swapped sections moves as one group with a line where it was, and in a gap what went comes before what came", () => {
  const now = ["# Harbour", "The harbour opens at nine every day of the week.", "## Hours", "Open from nine until six, closed on Christmas Day and Boxing Day.", "## Pricing", "Tickets cost five pounds.", "A new closing line."].join("\n\n");
  const { rows, counts } = compareVersions(before, now);
  expect(counts).toEqual({ changed: 0, added: 1, removed: 1, moved: 1 });
  expect(rows.map((row) => [row.kind, row.section ?? "", row.pieces.map((piece) => piece.text).join("")])).toEqual([
    ["same", "", "# Harbour"],
    ["same", "", "The harbour opens at nine every day of the week."],
    ["movedAway", "Pricing", ""],
    ["same", "", "## Hours"],
    ["same", "", "Open from nine until six, closed on Christmas Day and Boxing Day."],
    ["removed", "", "Old line."],
    ["moved", "Pricing", "## Pricing"],
    ["moved", "Pricing", "Tickets cost five pounds."],
    ["added", "", "A new closing line."],
  ]);
});

test("a paragraph that moved and changed keeps its word diff, and one under 20 letters and digits is removed and added instead", () => {
  const old = ["First paragraph about the long pier and its lights.", "Second paragraph about the boats in the harbour.", "Third paragraph about the gulls on the sea wall.", "Tiny one."].join("\n\n");
  const now = ["Tiny one.", "Second paragraph about the boats in the old harbour.", "Third paragraph about the gulls on the sea wall.", "First paragraph about the long pier and all its lights."].join("\n\n");
  const { rows, counts } = compareVersions(old, now);
  expect(rows.map((row) => row.kind)).toEqual(["movedAway", "added", "changed", "same", "removed", "moved"]);
  expect(counts).toEqual({ changed: 1, added: 1, removed: 1, moved: 1 });
  expect(rows[2]?.pieces).toEqual([
    { kind: "same", text: "Second paragraph about the boats in the " },
    { kind: "added", text: "old " },
    { kind: "same", text: "harbour." },
  ]);
  const moved = rows.find((row) => row.kind === "moved");
  expect(moved?.pieces).toEqual([
    { kind: "same", text: "First paragraph about the long pier and " },
    { kind: "added", text: "all " },
    { kind: "same", text: "its lights." },
  ]);
  expect(moved?.at).toBe(now.indexOf("First paragraph"));
});
