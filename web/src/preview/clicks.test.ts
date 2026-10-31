import { expect, test } from "vitest";
import { taskToggle } from "./clicks";

test("a task item's box character is found after its marker, inside quotes and lists of any kind", () => {
  expect(taskToggle("- [ ] buy milk")).toEqual({ at: 3, insert: "x" });
  expect(taskToggle("  * [x] nested")).toEqual({ at: 5, insert: " " });
  expect(taskToggle("> > 12) [X] quoted twice")).toEqual({ at: 9, insert: " " });
  expect(taskToggle("+\t[ ] tab")).toEqual({ at: 3, insert: "x" });
});

test("a line that is not a task item has nothing to toggle", () => {
  expect([taskToggle("- [] empty"), taskToggle("text [ ] later"), taskToggle("-[ ] no space"), taskToggle("- [y] other"), taskToggle("")]).toEqual([undefined, undefined, undefined, undefined, undefined]);
});
