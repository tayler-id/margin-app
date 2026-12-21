import { expect, test } from "vitest";
import { layoutDetail } from "./layouts";

// M24.60: Layouts… lists each saved layout with how many tabs it opens and its mode.

test("a layout's row says how many tabs it opens and its mode, by the mode's menu name", () => {
  expect(layoutDetail({ name: "Writing", tabs: 2, mode: "split" })).toBe("2 tabs · Editor and Preview");
  expect(layoutDetail({ name: "Reading", tabs: 1, mode: "preview" })).toBe("1 tab · Preview");
  expect(layoutDetail({ name: "Plain", tabs: 3, mode: "edit" })).toBe("3 tabs · Editor");
});
