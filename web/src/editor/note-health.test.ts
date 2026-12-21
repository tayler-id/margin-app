import { ChangeSet, Text } from "@codemirror/state";
import { expect, test } from "vitest";
import type { HealthIssue } from "../bridge/protocol";
import { followed, linkTo, noteName, placed, unlink } from "./note-health";

const ghost = (line: number): HealthIssue => ({ kind: "missingNote", line, target: "Ghost" });
const spans = (rows: readonly { from: number; to: number }[]) => rows.map(({ from, to }) => [from, to]);

// Line 2 starts at 6, line 3 at 22 and line 4 at 58.
const note = Text.of(["# Day", "[[Ghost]] first", "Both [[Ghost]] and [[Ghost|again]].", "[x](Other.md)"]);

test("a link is found by its place in the line, the second to one target by number", () => {
  expect(linkTo("[[Ghost]] and [[Plan]] and [[Ghost|g]]", "Ghost")).toEqual({ from: 0, to: 9, text: "Ghost" });
  expect(linkTo("[[Ghost]] and [[Plan]] and [[Ghost|g]]", "Ghost", 1)).toEqual({ from: 27, to: 38, text: "g" });
  expect(linkTo("[[Ghost]] and [[Plan]] and [[Ghost|g]]", "Ghost", 2)).toBeNull();
  // A Markdown link and a wikilink to one target count in the line's order.
  expect(linkTo("A [gone](Ghost) then [[Ghost]]", "Ghost")).toEqual({ from: 2, to: 15, text: "gone" });
  expect(linkTo("A [gone](Ghost) then [[Ghost]]", "Ghost", 1)).toEqual({ from: 21, to: 30, text: "Ghost" });
});

test("each issue sits at its own link, or at its line's start when the line has no such link", () => {
  const issues = [ghost(1), ghost(2), ghost(2), { kind: "missingNote", line: 3, target: "Elsewhere.md" } as const, ghost(9)];
  expect(spans(placed(issues, note))).toEqual([
    [6, 15],
    [27, 36],
    [41, 56],
    [58, 58],
    [58, 58],
  ]);
});

test("rows move with their links through an edit, and a row whose link is cut or renamed goes", () => {
  // The last row's link is one the page cannot find, so it keeps to its line's start.
  const rows = placed([ghost(1), ghost(2), ghost(2), { kind: "missingNote", line: 3, target: "Elsewhere.md" }], note);
  const after = (...specs: { from: number; to?: number; insert?: string }[]) => {
    const changes = ChangeSet.of(specs, note.length);
    return spans(followed(rows, changes, changes.apply(note)));
  };
  // A line typed above moves every row.
  expect(after({ from: 0, insert: "Top\n" })).toEqual([
    [10, 19],
    [31, 40],
    [45, 60],
    [62, 62],
  ]);
  // Text typed right before a link moves it, and text typed right after stays outside it.
  expect(after({ from: 6, insert: "See " }, { from: 15, insert: "s" })).toEqual([
    [10, 19],
    [32, 41],
    [46, 61],
    [63, 63],
  ]);
  // A link that names another note is no longer the one the report found.
  expect(after({ from: 8, to: 13, insert: "Plan" })).toEqual([
    [26, 35],
    [40, 55],
    [57, 57],
  ]);
  // A cut line takes its row with it.
  expect(after({ from: 6, to: 22 })).toEqual([
    [11, 20],
    [25, 40],
    [42, 42],
  ]);
  // A new alias leaves a link to the same target.
  expect(after({ from: 49, to: 54, insert: "more" })).toEqual([
    [6, 15],
    [27, 36],
    [41, 55],
    [57, 57],
  ]);
});

test("Create Note names a note by its path without .md, decoded when its escapes are sound", () => {
  expect(noteName("Ghost")).toBe("Ghost");
  expect(noteName("Gone%20Note.md")).toBe("Gone Note");
  expect(noteName("Notes/50%25 off.MD")).toBe("Notes/50% off");
  expect(noteName("100%.md")).toBe("100%");
});

test("Remove Link leaves a link's text, and an image or an embed goes", () => {
  expect(unlink("See [[Ghost]] today", "Ghost")).toBe("See Ghost today");
  expect(unlink("See [[Ghost|the ghost]] today", "Ghost")).toBe("See the ghost today");
  expect(unlink("Back to [[Plan#Old pricing]].", "Plan#Old pricing")).toBe("Back to Plan Old pricing.");
  expect(unlink("Jump to [[#Nowhere]]", "#Nowhere")).toBe("Jump to Nowhere");
  expect(unlink("A [gone note](Gone.md) here", "Gone.md")).toBe("A gone note here");
  expect(unlink('A [titled](<Some Note.md> "T") here', "Some Note.md")).toBe("A titled here");
  expect(unlink("Pic ![b](attachments/gone.png) end", "attachments/gone.png")).toBe("Pic  end");
  expect(unlink("Embed ![[photos/c.png|300]] end", "photos/c.png")).toBe("Embed  end");
  // Only the link to the target changes, the first of two the same.
  expect(unlink("[[Ghost]] and [[Plan]] and [[Ghost]]", "Ghost")).toBe("Ghost and [[Plan]] and [[Ghost]]");
  expect(unlink("No links here", "Ghost")).toBeNull();
});
