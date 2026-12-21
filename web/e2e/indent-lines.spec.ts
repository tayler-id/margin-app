import { expect, test, type Page } from "@playwright/test";
import { checkEdits as check } from "./edit-cases";
import { openEditorPage, receive, scrollToEnd, sent } from "./editor-page";

/**
 * The text the page last gave native. It saves on its own after an edit, and under a loaded run that
 * save can come before the flush, which then has nothing unsaved and answers null.
 */
async function lastText(page: Page): Promise<string> {
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (flushed) return flushed.text;
  const saves = ((await sent(page)) as { type: string; text?: string }[]).filter(({ type }) => type === "save");
  const text = saves.at(-1)?.text;
  if (text === undefined) throw new Error("the page neither flushed nor saved any text");
  return text;
}

test("Tab over a selection of several lines indents each line, in prose, in a fenced block and in a quote", async ({ page }) => {
  await check(page, [
    ["«one\ntwo»", ["Tab"], "\tone\n\ttwo"],
    ["```js\n«if (a) {\n\n  b();\n}»\n```", ["Tab"], "```js\n\tif (a) {\n\n\t  b();\n\t}\n```"],
    ["> «a\n> b»", ["Tab"], "> \ta\n> \tb"],
    ["«one\ntwo\n»three", ["Tab"], "\tone\n\ttwo\nthree"],
  ]);
});

test("the selection stays on its lines, so a second Tab indents again and Shift-Tab takes a level back", async ({ page }) => {
  await check(page, [
    ["«one\ntwo»", ["Tab", "Tab"], "\t\tone\n\t\ttwo"],
    ["«one\ntwo»", ["Tab", "Shift+Tab"], "one\ntwo"],
    ["«one\ntwo»", ["Tab", "Tab", "Shift+Tab"], "\tone\n\ttwo"],
    ["«    one\n  two\n\tthree»", ["Shift+Tab"], "one\ntwo\nthree"],
    ["«one\ntwo»", ["Shift+Tab"], "one\ntwo"],
  ]);
});

test("one undo takes back one press", async ({ page }) => {
  await check(page, [
    ["«one\ntwo»", ["Tab", "Tab", "Meta+z"], "\tone\n\ttwo"],
    ["«\t\tone\n\t\ttwo»", ["Shift+Tab", "Meta+z"], "\t\tone\n\t\ttwo"],
    ["«\t\tone\n\t\ttwo»", ["Shift+Tab", "Shift+Tab", "Meta+z"], "\tone\n\ttwo"],
    ["- a\n  - b\n    - c|", ["Shift+Tab", "Shift+Tab", "Meta+z"], "- a\n  - b\n  - c|"],
    ["«one\ntwo»", ["Tab", "Meta+z", "type:x"], "x"],
  ]);
});

test("a selection within one line is typed over as before, and a list's items nest", async ({ page }) => {
  await check(page, [
    ["one «two» three", ["Tab"], "one \t three"],
    ["- a\n«- b\n- c»", ["Tab"], "- a\n  - b\n  - c"],
    ["1. a\n«   1. b\n   2. c»", ["Shift+Tab"], "1. a\n2. b\n3. c"],
  ]);
});

test("Tab over the whole of a long note leaves the view where it was", async ({ page }) => {
  await openEditorPage(page);
  const text = Array.from({ length: 400 }, (_, n) => `line ${n + 1}`).join("\n");
  await receive(page, { type: "openDocument", id: "Long.md", epoch: 1, text, profile: "all", selection: { anchor: 0, head: 0 } });
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+a");
  await page.keyboard.press("Tab");
  await page.waitForTimeout(300);
  const lines = (await lastText(page)).split("\n");
  expect([lines.length, lines[0], lines[399]]).toEqual([400, "\tline 1", "\tline 400"]);
  expect(await page.locator(".cm-scroller").evaluate((node) => node.scrollTop)).toBe(0);
});

const list = Array.from({ length: 400 }, (_, n) => `- item ${n + 1}`).join("\n");
const scrollTop = (page: import("@playwright/test").Page): Promise<number> => page.locator(".cm-scroller").evaluate((node) => node.scrollTop);

test("Tab over many selected list items leaves the view where it was", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "List.md", epoch: 1, text: list, profile: "all", selection: { anchor: 0, head: 0 } });
  await page.locator(".cm-content").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Meta+Shift+ArrowDown");
  // Selecting to the end scrolls there. The user scrolls back to the top before pressing Tab.
  await expect(async () => {
    await page.locator(".cm-scroller").evaluate((node) => {
      node.scrollTop = 0;
    });
    await page.waitForTimeout(150);
    expect(await scrollTop(page)).toBe(0);
  }).toPass({ timeout: 10000 });
  await page.keyboard.press("Tab");
  await page.waitForTimeout(300);
  const lines = (await lastText(page)).split("\n");
  expect([lines[0], lines[1], lines[399]]).toEqual(["- item 1", "  - item 2", "  - item 400"]);
  expect(await scrollTop(page)).toBe(0);
});

test("Tab at a caret the view has left still brings the caret back into view", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "List.md", epoch: 1, text: list, profile: "all", selection: { anchor: 10, head: 10 } });
  await page.locator(".cm-content").focus();
  await scrollToEnd(page, "item 400");
  expect(await scrollTop(page)).toBeGreaterThan(5000);
  await page.keyboard.press("Tab");
  await page.locator(".cm-line", { hasText: "item 2" }).first().waitFor({ timeout: 5000 });
  expect((await lastText(page)).split("\n").slice(0, 3)).toEqual(["- item 1", "  - item 2", "- item 3"]);
  expect(await scrollTop(page)).toBeLessThan(200);
});
