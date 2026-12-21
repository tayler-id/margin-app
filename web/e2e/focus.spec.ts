import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M17.1: Focus Mode dims every line outside the caret's block and hides the footer.

const id = "Plan.md";
const text = ["# Plan", "", "First paragraph", "on two lines.", "", "- one", "- two", "", "Last line"].join("\n");
const base = { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: false };

const setFocus = (page: Page, focusMode: boolean) => receive(page, { type: "setSettings", settings: { ...base, focusMode } });

async function open(page: Page, focusMode: boolean): Promise<void> {
  await openEditorPage(page);
  await setFocus(page, focusMode);
  await receive(page, { type: "openDocument", id, epoch: 1, text, profile: "all" });
  await page.locator(".cm-content").focus();
  await expect(page.locator(".cm-line")).toHaveCount(9);
}

/** The 0-based lines that carry the dimmed class. */
const dimmed = (page: Page) => page.locator(".cm-line").evaluateAll((lines) => lines.flatMap((line, index) => (line.classList.contains("cm-unfocused") ? [index] : [])));
const opacities = (page: Page) => page.locator(".cm-line").evaluateAll((lines) => lines.map((line) => getComputedStyle(line).opacity));
const noteText = async (page: Page) => ((await receive(page, { type: "flush" })) as { text: string }).text;

test("Focus Mode dims exactly the lines outside the caret's block, and follows the caret", async ({ page }) => {
  await open(page, true);
  await page.keyboard.press("Meta+ArrowUp");
  await expect.poll(() => dimmed(page)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(await opacities(page)).toEqual(["1", "0.4", "0.4", "0.4", "0.4", "0.4", "0.4", "0.4", "0.4"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => dimmed(page)).toEqual([0, 1, 4, 5, 6, 7, 8]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => dimmed(page)).toEqual([0, 1, 2, 3, 4, 6, 7, 8]);
  // Typing in the lit item keeps it lit, and a new item under it takes the light.
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await expect.poll(() => dimmed(page)).toEqual([0, 1, 2, 3, 4, 6, 7, 8]);
  await page.keyboard.press("Enter");
  await page.keyboard.type("new");
  expect((await noteText(page)).split("\n").slice(5, 8)).toEqual(["- one!", "- new", "- two"]);
  await expect.poll(() => dimmed(page)).toEqual([0, 1, 2, 3, 4, 5, 7, 8, 9]);
});

test("Focus Mode hides the footer, and both come back when it turns off", async ({ page }) => {
  await open(page, false);
  await expect.poll(() => dimmed(page)).toEqual([]);
  await expect(page.locator("footer.counts")).toBeVisible();
  await page.keyboard.press("Meta+ArrowDown");
  await setFocus(page, true);
  await expect.poll(() => dimmed(page)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  await expect(page.locator("footer.counts")).toBeHidden();
  await setFocus(page, false);
  await expect.poll(() => dimmed(page)).toEqual([]);
  await expect(page.locator("footer.counts")).toBeVisible();
  expect(await opacities(page)).toEqual(Array.from({ length: 9 }, () => "1"));
});

test("a note opened in Focus Mode is dimmed from the start, and so is one kept from before it", async ({ page }) => {
  await open(page, false);
  await receive(page, { type: "openDocument", id: "Other.md", epoch: 2, text: "One\n\nTwo\n\nThree", profile: "all", selection: { anchor: 5, head: 5 } });
  await expect(page.locator(".cm-line")).toHaveCount(5);
  await setFocus(page, true);
  await expect.poll(() => dimmed(page)).toEqual([0, 1, 3, 4]);
  // Plan.md's editor state was kept from before Focus Mode came on, while Other.md was open.
  await receive(page, { type: "openDocument", id, epoch: 3, text, profile: "all", selection: { anchor: 0, head: 0 } });
  await expect(page.locator(".cm-line")).toHaveCount(9);
  await expect.poll(() => dimmed(page)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
});
