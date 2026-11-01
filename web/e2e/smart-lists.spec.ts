import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

type Case = [before: string, keys: string[], after: string];

let opened = 0;

/**
 * Opens `before` as a new note with the caret at `|`, or the selection from `«` to `»`, presses
 * `keys`, and returns the note's text. After a caret case it types a mark first, so `|` in the
 * result shows where the caret ended.
 */
async function edit(page: Page, before: string, keys: string[]): Promise<string> {
  const selecting = before.includes("«");
  const anchor = selecting ? before.indexOf("«") : before.indexOf("|");
  const head = selecting ? before.indexOf("»") - 1 : anchor;
  if (anchor < 0 || head < anchor) throw new Error(`no caret or selection in ${JSON.stringify(before)}`);
  opened += 1;
  const text = before.replace(/[|«»]/g, "");
  await receive(page, { type: "openDocument", id: `List ${opened}.md`, epoch: opened, text, profile: "all", selection: { anchor, head } });
  await page.locator(".cm-content").focus();
  for (const key of keys) await page.keyboard.press(key);
  if (!selecting) await page.keyboard.type("§");
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (!flushed) return text;
  return flushed.text.replace("§", "|");
}

async function check(page: Page, cases: Case[]): Promise<void> {
  await openEditorPage(page);
  for (const [before, keys, after] of cases) {
    expect.soft(await edit(page, before, keys), `${JSON.stringify(before)} then ${keys.join(" ")}`).toBe(after);
  }
}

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
