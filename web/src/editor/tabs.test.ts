import { expect, test } from "vitest";
import { chosen, closed, kept, moved, newTab, noTabs, opened, restored, stepped, type Tabs } from "./tabs";

const tabs = (current: number, ...ids: string[]): Tabs => ({ ids, current });

test("the first note opened is the one tab", () => {
  expect(opened(noTabs, "A.md")).toEqual(tabs(0, "A.md"));
});

test("a note opened goes in the current tab, or to the tab that already holds it", () => {
  expect(opened(tabs(0, "A.md"), "B.md")).toEqual(tabs(0, "B.md"));
  expect(opened(tabs(1, "A.md", "B.md", "C.md"), "D.md")).toEqual(tabs(1, "A.md", "D.md", "C.md"));
  expect(opened(tabs(0, "A.md", "B.md", "C.md"), "C.md")).toEqual(tabs(2, "A.md", "B.md", "C.md"));
  expect(opened(tabs(1, "A.md", "B.md"), "B.md")).toEqual(tabs(1, "A.md", "B.md"));
});

test("a new tab opens on the current note right after it, and the next note opened fills it", () => {
  const two = newTab(tabs(0, "A.md", "C.md"));
  expect(two).toEqual(tabs(1, "A.md", "A.md", "C.md"));
  expect(opened(two, "B.md")).toEqual(tabs(1, "A.md", "B.md", "C.md"));
  // The note on screen is in the new tab already, so opening it again changes nothing.
  expect(opened(two, "A.md")).toEqual(two);
  expect(newTab(noTabs)).toEqual(noTabs);
});

test("closing the current tab goes to the one before it, or after it when it was first", () => {
  expect(closed(tabs(1, "A.md", "B.md", "C.md"), 1)).toEqual({ tabs: tabs(0, "A.md", "C.md"), open: "A.md" });
  expect(closed(tabs(0, "A.md", "B.md"), 0)).toEqual({ tabs: tabs(0, "B.md"), open: "B.md" });
});

test("closing another tab keeps the current note, and the last tab stays", () => {
  expect(closed(tabs(2, "A.md", "B.md", "C.md"), 0)).toEqual({ tabs: tabs(1, "B.md", "C.md") });
  expect(closed(tabs(0, "A.md", "B.md", "C.md"), 2)).toEqual({ tabs: tabs(0, "A.md", "B.md") });
  expect(closed(tabs(0, "A.md"), 0)).toEqual({ tabs: tabs(0, "A.md") });
  expect(closed(tabs(0, "A.md", "B.md"), 5)).toEqual({ tabs: tabs(0, "A.md", "B.md") });
});

test("closing a tab that holds the note on screen asks for no open", () => {
  expect(closed(tabs(1, "A.md", "A.md", "B.md"), 1)).toEqual({ tabs: tabs(0, "A.md", "B.md") });
});

test("choosing a tab makes it current and asks native for its note", () => {
  expect(chosen(tabs(0, "A.md", "B.md", "C.md"), 2)).toEqual({ tabs: tabs(2, "A.md", "B.md", "C.md"), open: "C.md" });
  expect(chosen(tabs(1, "A.md", "B.md"), 1)).toEqual({ tabs: tabs(1, "A.md", "B.md") });
  expect(chosen(tabs(1, "A.md", "A.md"), 0)).toEqual({ tabs: tabs(0, "A.md", "A.md") });
  expect(chosen(tabs(0, "A.md", "B.md"), 4)).toEqual({ tabs: tabs(0, "A.md", "B.md") });
});

test("next and previous go round the row", () => {
  expect(stepped(tabs(0, "A.md", "B.md", "C.md"), 1)).toEqual({ tabs: tabs(1, "A.md", "B.md", "C.md"), open: "B.md" });
  expect(stepped(tabs(2, "A.md", "B.md", "C.md"), 1)).toEqual({ tabs: tabs(0, "A.md", "B.md", "C.md"), open: "A.md" });
  expect(stepped(tabs(0, "A.md", "B.md", "C.md"), -1)).toEqual({ tabs: tabs(2, "A.md", "B.md", "C.md"), open: "C.md" });
  expect(stepped(tabs(0, "A.md"), 1)).toEqual({ tabs: tabs(0, "A.md") });
});

test("a renamed or moved note keeps its tab, in every tab that holds it", () => {
  expect(moved(tabs(1, "A.md", "Old.md", "Old.md"), "Old.md", "Work/New.md")).toEqual(tabs(1, "A.md", "Work/New.md", "Work/New.md"));
  expect(moved(tabs(0, "A.md"), "B.md", "C.md")).toEqual(tabs(0, "A.md"));
});

test("a tab whose note has left the folder closes, and the current tab stays where it is", () => {
  expect(kept(tabs(2, "A.md", "Gone.md", "C.md", "D.md"), new Set(["A.md", "C.md", "D.md"]))).toEqual(tabs(1, "A.md", "C.md", "D.md"));
  expect(kept(tabs(0, "A.md", "Gone.md", "C.md"), new Set(["A.md", "C.md"]))).toEqual(tabs(0, "A.md", "C.md"));
  // The note on screen is native's to replace, so its tab stays until native opens another.
  expect(kept(tabs(1, "A.md", "Gone.md"), new Set(["A.md"]))).toEqual(tabs(1, "A.md", "Gone.md"));
});

// M24.60: a saved layout's tabs come back in their order with the same tab current.
test("restoring tabs makes them the row and asks native for the current tab's note when the screen shows another", () => {
  expect(restored(tabs(0, "Pier.md"), tabs(1, "Pier.md", "Draft.md"))).toEqual({ tabs: tabs(1, "Pier.md", "Draft.md"), open: "Draft.md" });
  expect(restored(tabs(0, "Pier.md"), tabs(1, "Draft.md", "Pier.md"))).toEqual({ tabs: tabs(1, "Draft.md", "Pier.md") });
  expect(restored(noTabs, tabs(0, "Pier.md"))).toEqual({ tabs: tabs(0, "Pier.md"), open: "Pier.md" });
  // A layout whose notes are all gone leaves the row as it is.
  expect(restored(tabs(0, "Pier.md"), noTabs)).toEqual({ tabs: tabs(0, "Pier.md") });
});
