import { expect, test } from "vitest";
import { workspaceRow } from "./workspaces";

// M34.3: Switch Workspace… lists each workspace by name, the open one checked, with its path under it.

test("a workspace's row is its name, a check on the open one, and its path, after Missing when it is gone", () => {
  expect(workspaceRow({ path: "/Users/someone/Notes", name: "Notes", place: "~/Notes", missing: false, current: true })).toEqual({ path: "/Users/someone/Notes", text: "Notes", lead: "✓", detail: "~/Notes" });
  expect(workspaceRow({ path: "/Users/someone/Work", name: "Work", place: "~/Work", missing: false, current: false })).toEqual({ path: "/Users/someone/Work", text: "Work", detail: "~/Work" });
  expect(workspaceRow({ path: "/Volumes/Stick/Notes", name: "Stick", place: "/Volumes/Stick/Notes", missing: true, current: false })).toEqual({ path: "/Volumes/Stick/Notes", text: "Stick", detail: "Missing · /Volumes/Stick/Notes" });
});
