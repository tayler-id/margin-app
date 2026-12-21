import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

async function saves(page: Page): Promise<unknown[]> {
  return (await sent(page)).filter((m) => (m as { type: string }).type === "save");
}

async function openAtEnd(page: Page, text: string, options: Parameters<typeof openEditorPage>[1] = {}): Promise<void> {
  await openEditorPage(page, options);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 4, text, profile: "github" });
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+ArrowDown");
}

test("typing posts one save, 400 ms after the last keystroke, with the epoch, version and text", async ({ page }) => {
  await openAtEnd(page, "start");
  await page.keyboard.type("abc");
  const typed = Date.now();
  await page.waitForTimeout(200);
  expect(await saves(page)).toEqual([]);
  await expect.poll(() => saves(page), { timeout: 2000 }).toEqual([{ type: "save", id: "Note.md", epoch: 4, version: 3, text: "startabc" }]);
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
  expect(await receive(page, { type: "flush" })).toEqual({ id: "Note.md", epoch: 4, version: 1, text: "start!" });
  expect(await receive(page, { type: "flush" })).toBeNull();
  await page.waitForTimeout(700);
  expect(await saves(page)).toEqual([]);
});

test("a save native refuses stays unsaved, so the next flush still returns the text", async ({ page }) => {
  await openAtEnd(page, "start", { rejectSaves: true });
  await page.keyboard.type("!");
  await expect.poll(() => saves(page), { timeout: 2000 }).toEqual([{ type: "save", id: "Note.md", epoch: 4, version: 1, text: "start!" }]);
  await expect(page.getByRole("alert")).toHaveText("unknown field notes");
  expect(await receive(page, { type: "flush" })).toEqual({ id: "Note.md", epoch: 4, version: 1, text: "start!" });
});

test("a save native could not write stays unsaved and says why until a write works", async ({ page }) => {
  await openAtEnd(page, "start", { saveReplies: [{ outcome: "failed", reason: "The disk is full." }] });
  await page.keyboard.type("!");
  await expect(page.getByRole("alert")).toHaveText("The disk is full.");
  expect(await receive(page, { type: "flush" })).toEqual({ id: "Note.md", epoch: 4, version: 1, text: "start!" });
  await receive(page, { type: "saveReport", epoch: 4, version: 1, outcome: "written" });
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("flushed text that native could not write stays unsaved and says why", async ({ page }) => {
  await openAtEnd(page, "start");
  await page.keyboard.type("!");
  expect(await receive(page, { type: "flush" })).toEqual({ id: "Note.md", epoch: 4, version: 1, text: "start!" });
  await receive(page, { type: "saveReport", epoch: 4, version: 1, outcome: "failed", reason: "The disk is full." });
  await expect(page.getByRole("alert")).toHaveText("The disk is full.");
  expect(await receive(page, { type: "flush" })).toEqual({ id: "Note.md", epoch: 4, version: 1, text: "start!" });
  await page.keyboard.type("?");
  await expect.poll(() => saves(page), { timeout: 2000 }).toEqual([{ type: "save", id: "Note.md", epoch: 4, version: 2, text: "start!?" }]);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a report for an earlier opening leaves the open note alone", async ({ page }) => {
  await openAtEnd(page, "start");
  await page.keyboard.type("!");
  expect(await receive(page, { type: "flush" })).toEqual({ id: "Note.md", epoch: 4, version: 1, text: "start!" });
  await receive(page, { type: "saveReport", epoch: 3, version: 1, outcome: "failed", reason: "The disk is full." });
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await receive(page, { type: "flush" })).toBeNull();
});

test("opening a note posts no save", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "start", profile: "github" });
  await page.waitForTimeout(700);
  expect(await saves(page)).toEqual([]);
});
