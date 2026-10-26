import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

let openings = 0;

async function open(page: Page, id: string, text: string): Promise<void> {
  openings += 1;
  await receive(page, { type: "openDocument", id, epoch: openings, text, profile: "github" });
}

async function typeAtEnd(page: Page, text: string): Promise<void> {
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.type(text);
}

const content = (page: Page) => page.locator(".cm-content");

test("undo history survives switching to another note and back", async ({ page }) => {
  await openEditorPage(page);
  await open(page, "A.md", "alpha");
  await typeAtEnd(page, " one");
  await open(page, "B.md", "beta");
  await typeAtEnd(page, " two");
  await open(page, "A.md", "alpha one");
  await expect(content(page)).toHaveText("alpha one");
  await page.keyboard.press("Meta+z");
  await expect(content(page)).toHaveText("alpha");
  await open(page, "B.md", "beta two");
  await page.keyboard.press("Meta+z");
  await expect(content(page)).toHaveText("beta");
});

test("a note whose text changed on disk opens fresh, with nothing to undo", async ({ page }) => {
  await openEditorPage(page);
  await open(page, "A.md", "alpha");
  await typeAtEnd(page, " one");
  await open(page, "B.md", "beta");
  await open(page, "A.md", "edited in vim");
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+z");
  await expect(content(page)).toHaveText("edited in vim");
});

test("the cache holds 20 notes: history survives 19 others but not 20", async ({ page }) => {
  await openEditorPage(page);
  await open(page, "n0.md", "zero");
  await typeAtEnd(page, "!");
  for (let i = 1; i <= 19; i += 1) await open(page, `n${i}.md`, `note ${i}`);
  await open(page, "n0.md", "zero!");
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+z");
  await expect(content(page)).toHaveText("zero");

  await typeAtEnd(page, "?");
  for (let i = 1; i <= 20; i += 1) await open(page, `m${i}.md`, `other ${i}`);
  await open(page, "n0.md", "zero?");
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+z");
  await expect(content(page)).toHaveText("zero?");
});
