import { test } from "@playwright/test";
import { checkEdits } from "./edit-cases";

// One test per editor row of the spec's keyboard map. ⌘K, find, the outline and plain paste
// have their own boxes and tests.

test("⌘B and ⌘I wrap the selection or insert markers, take them off again, and undo in one step", async ({ page }) => {
  await checkEdits(page, [
    ["a «word» b", ["Meta+b", "type:|"], "a **|** b"],
    ["a **«word»** b", ["Meta+b", "type:|"], "a | b"],
    ["a «**word**» b", ["Meta+b", "type:|"], "a | b"],
    ["a «word »b", ["Meta+b", "type:|"], "a **|** b"],
    ["a |b", ["Meta+b"], "a **|**b"],
    ["a **|**b", ["Meta+b"], "a |b"],
    ["a «word» b", ["Meta+b", "Meta+z"], "a word b"],
    ["a «word» b", ["Meta+i", "type:|"], "a *|* b"],
    ["a *«word»* b", ["Meta+i", "type:|"], "a | b"],
    ["a **«word»** b", ["Meta+i", "type:|"], "a ***|*** b"],
    ["a ***«word»*** b", ["Meta+i", "type:|"], "a **|** b"],
    ["a ***«word»*** b", ["Meta+b", "type:|"], "a *|* b"],
    ["a |b", ["Meta+i"], "a *|*b"],
  ]);
});

test("⌘⇧X wraps the selection in strikethrough or takes it off", async ({ page }) => {
  await checkEdits(page, [
    ["a «word» b", ["Meta+Shift+KeyX", "type:|"], "a ~~|~~ b"],
    ["a ~~«word»~~ b", ["Meta+Shift+KeyX", "type:|"], "a | b"],
    ["a |b", ["Meta+Shift+KeyX"], "a ~~|~~b"],
  ]);
});

test("⌘⇧C wraps the selection in inline code or takes it off", async ({ page }) => {
  await checkEdits(page, [
    ["call «run()» now", ["Meta+Shift+KeyC", "type:|"], "call `|` now"],
    ["call `«run()»` now", ["Meta+Shift+KeyC", "type:|"], "call | now"],
    ["a |b", ["Meta+Shift+KeyC"], "a `|`b"],
  ]);
});

test("⌘⇧K fences the selected lines as a code block, or takes the fences off the block around the caret", async ({ page }) => {
  await checkEdits(page, [
    ["|", ["Meta+Shift+KeyK"], "```\n|\n```"],
    ["let x = 1|", ["Meta+Shift+KeyK"], "```\nlet x = 1|\n```"],
    ["a\nb|c\nd", ["Meta+Shift+KeyK"], "a\n```\nb|c\n```\nd"],
    ["a\nb«b\nc»c\nd", ["Meta+Shift+KeyK", "type:|"], "a\n```\nb|c\n```\nd"],
    ["```\nlet x|\n```", ["Meta+Shift+KeyK"], "let x|"],
    ["```swift\na\nb|\nc\n```\nafter", ["Meta+Shift+KeyK"], "a\nb|\nc\nafter"],
  ]);
});

test("⌥⌘1 to ⌥⌘6 set the heading level and ⌥⌘0 makes the line a paragraph", async ({ page }) => {
  await checkEdits(page, [
    ["Title|", ["Alt+Meta+Digit1"], "# Title|"],
    ["Title|", ["Alt+Meta+Digit2"], "## Title|"],
    ["# Ti|tle", ["Alt+Meta+Digit3"], "### Ti|tle"],
    ["Title|", ["Alt+Meta+Digit4"], "#### Title|"],
    ["Title|", ["Alt+Meta+Digit5"], "##### Title|"],
    ["Title|", ["Alt+Meta+Digit6"], "###### Title|"],
    ["###### Title|", ["Alt+Meta+Digit0"], "Title|"],
    ["> Title|", ["Alt+Meta+Digit2"], "> ## Title|"],
    ["«one\ntwo»", ["Alt+Meta+Digit2"], "## one\n## two"],
    ["Title|", ["Alt+Meta+Digit0"], "Title|"],
  ]);
});

test("⌘⇧8, ⌘⇧7 and ⌘⇧T make the selected lines a bullet list, a numbered list or task items, and take it off again", async ({ page }) => {
  await checkEdits(page, [
    ["milk|", ["Meta+Shift+Digit8"], "- milk|"],
    ["- milk|", ["Meta+Shift+Digit8"], "milk|"],
    ["1. milk|", ["Meta+Shift+Digit8"], "- milk|"],
    ["- [ ] milk|", ["Meta+Shift+Digit8"], "- milk|"],
    ["«- a\nb»", ["Meta+Shift+Digit8"], "- a\n- b"],
    ["«a\n\nb»", ["Meta+Shift+Digit8"], "- a\n\n- b"],
    ["milk|", ["Meta+Shift+Digit7"], "1. milk|"],
    ["«a\nb»", ["Meta+Shift+Digit7"], "1. a\n2. b"],
    ["«1. a\n2. b»", ["Meta+Shift+Digit7"], "a\nb"],
    ["1. a\nb|", ["Meta+Shift+Digit7"], "1. a\n2. b|"],
    ["  - b|", ["Meta+Shift+Digit7"], "  1. b|"],
    ["> milk|", ["Meta+Shift+Digit8"], "> - milk|"],
    ["milk|", ["Meta+Shift+KeyT"], "- [ ] milk|"],
    ["- milk|", ["Meta+Shift+KeyT"], "- [ ] milk|"],
    ["1. milk|", ["Meta+Shift+KeyT"], "1. [ ] milk|"],
    ["- [x] milk|", ["Meta+Shift+KeyT"], "milk|"],
  ]);
});

test("⌘⇧L toggles the task checkbox on the current line", async ({ page }) => {
  await checkEdits(page, [
    ["- [ ] milk|", ["Meta+Shift+KeyL"], "- [x] milk|"],
    ["- [x] milk|", ["Meta+Shift+KeyL"], "- [ ] milk|"],
    ["- [X] mi|lk", ["Meta+Shift+KeyL"], "- [ ] mi|lk"],
    ["> 1. [ ] quoted|", ["Meta+Shift+KeyL"], "> 1. [x] quoted|"],
    ["«- [ ] a\n- [x] b»", ["Meta+Shift+KeyL"], "- [x] a\n- [ ] b"],
    ["plain|", ["Meta+Shift+KeyL"], "plain|"],
  ]);
});
