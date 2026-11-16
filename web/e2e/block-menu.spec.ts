import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M33.4 in the built page: with Edit Without Marks on, a selection made with Shift and the arrows
// opens the popover, its block menu names the caret's block and changes it, and Select All opens
// nothing. With it off, the keys open no popover, as U18 has it.

const note = "First words here\n\n- item one\n\nlast";
// A flush answers null when nothing is unsaved, which the assertion then shows.
const fileText = async (page: Page): Promise<string | null> => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;
const popover = (page: Page) => page.getByRole("toolbar", { name: "Format" });
const menu = (page: Page) => popover(page).getByRole("combobox", { name: "Block" });

async function open(page: Page, editWithoutMarks: boolean, caret: number): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: true, remoteImages: false, hideSyntax: true, editWithoutMarks } });
  await receive(page, { type: "openDocument", id: "Blocks.md", epoch: 1, text: note, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

async function selectWithKeys(page: Page, count: number): Promise<void> {
  for (let n = 0; n < count; n += 1) await page.keyboard.press("Shift+ArrowRight");
}

test("a selection made with the keys opens the popover, and its block menu turns a paragraph into Heading 2", async ({ page }) => {
  await open(page, true, 0);
  await selectWithKeys(page, 5);
  await expect(popover(page)).toBeVisible();
  await expect(menu(page)).toHaveValue("text");
  await menu(page).selectOption("heading2");
  expect(await fileText(page)).toBe("## First words here\n\n- item one\n\nlast");
});

test("the block menu names a list item's kind and turns it into a task", async ({ page }) => {
  await open(page, true, note.indexOf("item"));
  await selectWithKeys(page, 4);
  await expect(menu(page)).toHaveValue("bullet");
  await menu(page).selectOption("task");
  expect(await fileText(page)).toBe("First words here\n\n- [ ] item one\n\nlast");
});

test("Select All opens no popover, and with Edit Without Marks off the keys open none either", async ({ page }) => {
  await open(page, true, 0);
  await page.keyboard.press("Meta+a");
  await page.waitForTimeout(200);
  await expect(popover(page)).toBeHidden();
  await open(page, false, 0);
  await selectWithKeys(page, 5);
  await page.waitForTimeout(200);
  await expect(popover(page)).toBeHidden();
});
