import { test } from "@playwright/test";
import { checkEdits as check } from "./edit-cases";

test("Enter continues a bullet, task, numbered, nested or quoted line", async ({ page }) => {
  await check(page, [
    ["- milk|", ["Enter"], "- milk\n- |"],
    ["* milk|", ["Enter"], "* milk\n* |"],
    ["+ milk|", ["Enter"], "+ milk\n+ |"],
    ["- [x] milk|", ["Enter"], "- [x] milk\n- [ ] |"],
    ["1. one|\n2. two", ["Enter"], "1. one\n2. |\n3. two"],
    ["3) three|", ["Enter"], "3) three\n4) |"],
    ["- a\n  - b|", ["Enter"], "- a\n  - b\n  - |"],
    ["> quote|", ["Enter"], "> quote\n> |"],
    ["> - quoted item|", ["Enter"], "> - quoted item\n> - |"],
  ]);
});

test("Enter on an empty item ends the list, or moves a nested item out one level", async ({ page }) => {
  await check(page, [
    ["- milk\n- |", ["Enter"], "- milk\n|"],
    ["- [ ] milk\n- [ ] |", ["Enter"], "- [ ] milk\n|"],
    ["1. one\n2. |", ["Enter"], "1. one\n|"],
    ["- one\n- two\n- |", ["Enter"], "- one\n- two\n|"],
    ["- |", ["Enter"], "|"],
    ["- a\n  - |", ["Enter"], "- a\n- |"],
    ["1. a\n   1. |", ["Enter"], "1. a\n2. |"],
  ]);
});

test("Enter on an empty quote line keeps the quote, and a second Enter ends it", async ({ page }) => {
  await check(page, [
    ["> quote\n> |", ["Enter"], "> quote\n>\n> |"],
    ["> quote\n> |", ["Enter", "Enter"], "> quote\n\n|"],
  ]);
});

test("Tab nests a list item under the one above it, with its children", async ({ page }) => {
  await check(page, [
    ["- a\n- b|", ["Tab"], "- a\n  - b|"],
    ["- a\n- b|c", ["Tab"], "- a\n  - b|c"],
    ["- [ ] a\n- [ ] b|", ["Tab"], "- [ ] a\n  - [ ] b|"],
    ["- a\n- b|\n  - c", ["Tab"], "- a\n  - b|\n    - c"],
    ["- a\n- b|\n  more\n- c", ["Tab"], "- a\n  - b|\n    more\n- c"],
    ["- a\n  - b\n- c|", ["Tab"], "- a\n  - b\n  - c|"],
    ["> - a\n> - b|", ["Tab"], "> - a\n>   - b|"],
    ["- a\n«- b\n- c»", ["Tab"], "- a\n  - b\n  - c"],
    ["- a|", ["Enter", "Tab"], "- a\n  - |"],
  ]);
});

test("Tab and Shift-Tab renumber the numbered lists an item leaves and joins", async ({ page }) => {
  await check(page, [
    ["1. a\n2. b|\n3. c", ["Tab"], "1. a\n   1. b|\n2. c"],
    ["1. a\n   1. b\n2. c|", ["Tab"], "1. a\n   1. b\n   2. c|"],
    ["10. a\n11. b|", ["Tab"], "10. a\n    1. b|"],
    ["1. a\n   1. b|\n2. c", ["Shift+Tab"], "1. a\n2. b|\n3. c"],
    ["1. a\n   1. b|\n   2. c\n2. d", ["Shift+Tab"], "1. a\n2. b|\n   1. c\n3. d"],
    ["1. a\n2. b|\n7. g", ["Tab"], "1. a\n   1. b|\n7. g"],
    ["1. one\n1. one|\n1. one", ["Tab"], "1. one\n   1. one|\n1. one"],
    ["1. one\n   1. one\n   1. one\n1. one|", ["Tab"], "1. one\n   1. one\n   1. one\n   1. one|"],
    ["1. one\n   1. one|\n1. one", ["Shift+Tab"], "1. one\n1. one|\n1. one"],
  ]);
});

test("Shift-Tab moves a nested item out one level, and the following items nest under it", async ({ page }) => {
  await check(page, [
    ["- a\n  - b|", ["Shift+Tab"], "- a\n- b|"],
    ["- a\n  - b|c", ["Shift+Tab"], "- a\n- b|c"],
    ["- a\n  - b|\n    - c", ["Shift+Tab"], "- a\n- b|\n  - c"],
    ["- a\n  - b|\n  - c", ["Shift+Tab"], "- a\n- b|\n  - c"],
    ["> - a\n>   - b|", ["Shift+Tab"], "> - a\n> - b|"],
  ]);
});

test("Tab leaves the first item of a list and Shift-Tab a top-level item where they are", async ({ page }) => {
  await check(page, [
    ["- a|\n- b", ["Tab"], "- a|\n- b"],
    ["- a|", ["Shift+Tab"], "- a|"],
  ]);
});

test("outside a list Tab types a tab and Shift-Tab does nothing, as in a Mac text view, and focus stays in the editor", async ({ page }) => {
  await check(page, [
    ["word|", ["Tab"], "word\t|"],
    ["one «two» three", ["Tab"], "one \t three"],
    ["\tword|", ["Shift+Tab"], "\tword|"],
  ]);
});
