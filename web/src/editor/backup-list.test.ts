import { expect, test } from "vitest";
import { backupRows, noteRows } from "./backup-list";

test("each backup reads as its day and time and its count of files", () => {
  const now = new Date(2026, 10, 14, 11, 0);
  const at = (day: number, hour: number) => new Date(2026, 10, day, hour, 30).toISOString();
  expect(backupRows([{ name: "a", at: at(14, 10), files: 4120 }, { name: "b", at: at(13, 9), files: 1 }], now)).toEqual([
    { name: "a", text: "Today 10:30", detail: "4,120 files" },
    { name: "b", text: "Yesterday 09:30", detail: "1 file" },
  ]);
});

test("each note reads as its path without the extension and what it is now", () => {
  expect(noteRows([{ path: "Projects/Plan.md", state: "changed" }, { path: "Gone.markdown", state: "gone" }, { path: "v1.2/Same.md", state: "same" }])).toEqual([
    { path: "Projects/Plan.md", text: "Projects/Plan", detail: "Changed since" },
    { path: "Gone.markdown", text: "Gone", detail: "No longer in the folder" },
    { path: "v1.2/Same.md", text: "v1.2/Same", detail: "Same as now" },
  ]);
});
