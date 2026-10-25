import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

async function saves(page: Page): Promise<unknown[]> {
  return (await sent(page)).filter((m) => (m as { type: string }).type === "save");
}

async function openAtEnd(page: Page, text: string): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", text, profile: "github" });
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+ArrowDown");
}

test("typing posts one save, 400 ms after the last keystroke, with the version and text", async ({ page }) => {
  await openAtEnd(page, "start");
  await page.keyboard.type("abc");
  const typed = Date.now();
  await page.waitForTimeout(200);
  expect(await saves(page)).toEqual([]);
  await expect.poll(() => saves(page), { timeout: 2000 }).toEqual([{ type: "save", id: "Note.md", version: 3, text: "startabc" }]);
  expect(Date.now() - typed).toBeGreaterThanOrEqual(350);
});

test("typing steadily for 4 s saves before the typing stops", async ({ page }) => {
  await openAtEnd(page, "");
  await page.keyboard.type("x".repeat(40), { delay: 100 });
  const during = await saves(page);
  expect(during.length).toBeGreaterThanOrEqual(1);
});

test("flush returns the unsaved text once, cancels the pending save, then returns null", async ({ page }) => {
  await openAtEnd(page, "start");
  await page.keyboard.type("!");
  expect(await receive(page, { type: "flush" })).toEqual({ id: "Note.md", version: 1, text: "start!" });
  expect(await receive(page, { type: "flush" })).toBeNull();
  await page.waitForTimeout(700);
  expect(await saves(page)).toEqual([]);
});

test("a save native refuses stays unsaved, so the next flush still returns the text", async ({ page }) => {
  await openEditorPage(page, { rejectSaves: true });
  await receive(page, { type: "openDocument", id: "Note.md", text: "start", profile: "github" });
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.type("!");
  await expect.poll(() => saves(page), { timeout: 2000 }).toEqual([{ type: "save", id: "Note.md", version: 1, text: "start!" }]);
  expect(await receive(page, { type: "flush" })).toEqual({ id: "Note.md", version: 1, text: "start!" });
});

test("opening a note posts no save", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", text: "start", profile: "github" });
  await page.waitForTimeout(700);
  expect(await saves(page)).toEqual([]);
});
