import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M33.5 in the built page: `:` and two letters list emoji shortcodes, a pick puts in the shortcode
// in a GitHub note and the emoji itself in an Obsidian note, Esc keeps what was typed, and no list
// opens after a digit or in a code span.

// A flush answers null when nothing is unsaved, which the assertion then shows.
const fileText = async (page: Page): Promise<string | null> => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;
const rows = (page: Page) => page.locator(".cm-tooltip-autocomplete li");

async function open(page: Page, profile: string, text = "Party "): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Party.md", epoch: 1, text, profile, selection: { anchor: text.length, head: text.length } });
  await page.locator(".cm-content").focus();
}

test("a GitHub note lists the shortcodes that start with the letters first, and Enter puts in the shortcode", async ({ page }) => {
  await open(page, "github");
  await page.keyboard.type(":tad");
  await expect(rows(page).first()).toHaveText("\u{1F389} :tada:");
  await page.keyboard.press("Enter");
  expect(await fileText(page)).toBe("Party :tada:");
});

test("an Obsidian note takes the emoji itself, and Tab picks it too", async ({ page }) => {
  await open(page, "obsidian");
  await page.keyboard.type(":tad");
  await expect(rows(page).first()).toHaveText("\u{1F389} :tada:");
  await page.keyboard.press("Tab");
  expect(await fileText(page)).toBe("Party \u{1F389}");
});

test("Esc closes the list and keeps the letters, and no list opens after a digit or in a code span", async ({ page }) => {
  await open(page, "github");
  await page.keyboard.type(":tad");
  await expect(rows(page).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(rows(page)).toHaveCount(0);
  expect(await fileText(page)).toBe("Party :tad");
  await open(page, "github", "Meet at 10");
  await page.keyboard.type(":30");
  await page.waitForTimeout(200);
  await expect(rows(page)).toHaveCount(0);
  await open(page, "github", "Some `");
  await page.keyboard.type(":tad");
  await page.waitForTimeout(200);
  await expect(rows(page)).toHaveCount(0);
});
