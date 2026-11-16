import { expect, test } from "vitest";
import { kickerOf, shownRows, summaryOf } from "./compare-snapshot";
import { compareVersions } from "./prose-diff";

// M24.54: the comparison's summary, its rows with runs of the same blocks folded, and each row's kicker.

test("the summary counts what changed, came, went and moved, and says when nothing did", () => {
  expect(summaryOf({ changed: 2, added: 1, removed: 0, moved: 1 })).toBe("2 changed, 1 added, 1 moved");
  expect(summaryOf({ changed: 0, added: 0, removed: 3, moved: 0 })).toBe("3 removed");
  expect(summaryOf({ changed: 0, added: 0, removed: 0, moved: 0 })).toBe("No changes since this snapshot.");
});

test("a run of the same blocks is one row with its count, and each other row keeps its place", () => {
  const old = ["One block here.", "Two block here.", "Three block here.", "Old ending."].join("\n\n");
  const now = ["One block here.", "Two block here.", "Three block here.", "Something else entirely."].join("\n\n");
  const { rows } = compareVersions(old, now);
  expect(shownRows(rows).map((row) => (row.kind === "folded" ? `same ${row.count} at ${row.at}` : row.kind))).toEqual(["same 3 at 0", "removed", "added"]);
});

test("a moved group's kicker names its section and which way it went, and the others name their kind", () => {
  const old = ["# Notes", "## Pricing", "Tickets cost five pounds.", "## Hours", "Open from nine until six, closed on Christmas Day and Boxing Day."].join("\n\n");
  const now = ["# Notes", "## Hours", "Open from nine until six, closed on Christmas Day and Boxing Day.", "## Pricing", "Tickets cost five pounds."].join("\n\n");
  const { rows } = compareVersions(old, now);
  expect(rows.map((row) => kickerOf(row, rows))).toEqual(["", "Pricing moved down", "", "", "Moved here", "Moved here"]);
  const prose = compareVersions("A long first paragraph about the pier.\n\nSecond one, short but long enough.", "Second one, short but long enough.\n\nA long first paragraph about the pier.").rows;
  expect(prose.map((row) => kickerOf(row, prose))).toEqual(["Moved here", "", "Second one, short but long… moved up"]);
  expect(["changed", "added", "removed"].map((kind) => kickerOf({ kind: kind as "changed", pieces: [] }, []))).toEqual(["Changed", "Added", "Removed"]);
});
