import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

async function saves(page: Page): Promise<unknown[]> {
  return (await sent(page)).filter((m) => (m as { type: string }).type === "save");
}

async function openWithCursorAfterOne(page: Page): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "one\ntwo\n", profile: "github" });
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.press("End");
}

test("an outside edit applies in place, keeps the cursor and posts no save", async ({ page }) => {
  await openWithCursorAfterOne(page);
  expect(await receive(page, { type: "applyExternalText", id: "Note.md", text: "zero\none\ntwo\n" })).toEqual({ applied: true });
  await page.waitForTimeout(700);
  expect(await saves(page)).toEqual([]);
  // An applied edit leaves nothing unsaved, so the next outside edit applies too.
  expect(await receive(page, { type: "applyExternalText", id: "Note.md", text: "zero\none\ntwo\nthree\n" })).toEqual({ applied: true });
  await page.keyboard.type("!");
  await expect.poll(() => saves(page), { timeout: 2000 }).toEqual([{ type: "save", id: "Note.md", epoch: 1, version: 3, text: "zero\none!\ntwo\nthree\n" }]);
});

test("an outside edit waits while the editor holds unsaved text", async ({ page }) => {
  await openWithCursorAfterOne(page);
  await page.keyboard.type("!");
  expect(await receive(page, { type: "applyExternalText", id: "Note.md", text: "zero\none\ntwo\n" })).toEqual({ applied: false });
  await expect(page.locator(".cm-content")).toHaveText("one!two");
});

test("an outside edit to a note that is not open is refused", async ({ page }) => {
  await openWithCursorAfterOne(page);
  expect(await receive(page, { type: "applyExternalText", id: "Other.md", text: "other\n" })).toEqual({ applied: false });
  await expect(page.locator(".cm-content")).toHaveText("onetwo");
});

test("a note deleted on disk says so until the next edit writes it again", async ({ page }) => {
  await openWithCursorAfterOne(page);
  await receive(page, { type: "markDeleted", id: "Note.md" });
  await expect(page.locator(".banner.deleted")).toHaveText("Margin writes the note again on your next edit.");
  await page.keyboard.type("!");
  await expect.poll(() => saves(page), { timeout: 2000 }).toEqual([{ type: "save", id: "Note.md", epoch: 1, version: 1, text: "one!\ntwo\n" }]);
  await expect(page.locator(".banner.deleted")).toHaveCount(0);
});

test("a note renamed outside saves under its new name", async ({ page }) => {
  await openWithCursorAfterOne(page);
  await receive(page, { type: "noteMoved", from: "Note.md", to: "Archive/Note.md" });
  await page.keyboard.type("!");
  await expect.poll(() => saves(page), { timeout: 2000 }).toEqual([{ type: "save", id: "Archive/Note.md", epoch: 1, version: 1, text: "one!\ntwo\n" }]);
});

test("a notice shows its text for a few seconds", async ({ page }) => {
  await openWithCursorAfterOne(page);
  await receive(page, { type: "notice", text: "Kept the disk version as Note (conflict 2026-10-26 1716).md" });
  await expect(page.locator(".toast")).toHaveText("Kept the disk version as Note (conflict 2026-10-26 1716).md");
  await expect(page.locator(".toast")).toHaveCount(0, { timeout: 8000 });
});
