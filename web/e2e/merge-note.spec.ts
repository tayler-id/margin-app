import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.181: Merge Note Into… lists the folder's other notes and sends the one chosen to native,
// which saves the open note, asks, merges it and opens the note chosen. This spec answers for native.

async function open(page: Page, options: { readOnly?: string } = {}): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page, { noteIds: ["Notes/Harbour.md", "Plan.md", "Work/Draft.md", "Gamma.md"] });
  await receive(page, { type: "openDocument", id: "Notes/Harbour.md", epoch: 4, text: "# Harbour\n\nForty.\n", profile: "all", ...(options.readOnly ? { readOnly: options.readOnly } : {}) });
  await page.locator(".cm-content").focus();
}

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Merge Note Into");
  await page.keyboard.press("Enter");
}

const merges = async (page: Page) => ((await sent(page)) as { type: string }[]).filter(({ type }) => type === "mergeNote");
const filter = (page: Page) => page.getByRole("combobox", { name: "Merge this note into" });

test("the list holds the folder's other notes by title, sorted, with each one's folder", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(filter(page)).toBeFocused();
  await expect(page.getByRole("listbox", { name: "Notes" }).getByRole("option")).toHaveText(["DraftWork", "Gamma", "Plan"]);
});

test("the note chosen goes to native with the open note's id and opening", async ({ page }) => {
  await open(page);
  await run(page);
  await filter(page).fill("pla");
  await page.keyboard.press("Enter");
  await expect.poll(() => merges(page)).toEqual([{ type: "mergeNote", id: "Notes/Harbour.md", epoch: 4, into: "Plan.md" }]);
  await expect(page.getByRole("listbox", { name: "Notes" })).toHaveCount(0);
  await expect(page.locator(".cm-content")).toBeFocused();
});

test("Escape closes the list and sends nothing", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(filter(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox", { name: "Notes" })).toHaveCount(0);
  expect(await merges(page)).toEqual([]);
});

test("a read-only note offers no list", async ({ page }) => {
  await open(page, { readOnly: "This file is locked." });
  await run(page);
  await page.waitForTimeout(300);
  await expect(filter(page)).toHaveCount(0);
  expect(await merges(page)).toEqual([]);
});
