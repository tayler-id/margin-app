import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M33.3 in the built page: with Edit Without Marks on, a line that holds only an image is one place
// for the caret, on the chosen surface. Backspace takes its line as one undo step, Enter starts a
// line under it, and a double-click opens Alt text and caption. The page cannot load margin-file:,
// so each image draws as its holder with "Image not found", which is where a click lands.

const note = "before\n![Cat](cat.png)\nafter";
// A flush answers null when nothing is unsaved, which the assertion then shows.
const fileText = async (page: Page): Promise<string | null> => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;

async function open(page: Page): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: true, remoteImages: false, hideSyntax: true, editWithoutMarks: true } });
  await receive(page, { type: "openDocument", id: "Pictures.md", epoch: 1, text: note, profile: "all", selection: { anchor: 6, head: 6 } });
  await expect(page.locator(".cm-image")).toHaveCount(1);
  await page.locator(".cm-content").focus();
}

test("one press steps onto an image, which sits on the chosen surface, and Backspace takes its line until undo brings it back", async ({ page }) => {
  await open(page);
  await expect(page.locator(".cm-line.cm-image-chosen")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".cm-line.cm-image-chosen")).toHaveCount(1);
  // The chosen surface, never an outline or a border.
  expect(await page.locator(".cm-line.cm-image-chosen .cm-image").evaluate((node) => [getComputedStyle(node).outlineStyle, getComputedStyle(node).borderTopStyle, getComputedStyle(node).backgroundColor])).toEqual(["none", "none", "rgba(0, 0, 0, 0.1)"]);
  await page.keyboard.press("Backspace");
  expect(await fileText(page)).toBe("before\nafter");
  await page.keyboard.press("Meta+z");
  expect(await fileText(page)).toBe(note);
});

test("Enter on an image starts a line under it", async ({ page }) => {
  await open(page);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.type("x");
  expect(await fileText(page)).toBe("before\n![Cat](cat.png)\nx\nafter");
});

test("a double-click on an image opens Alt text and caption with its alt text", async ({ page }) => {
  await open(page);
  await page.locator(".cm-image").dblclick();
  const sheet = page.getByRole("dialog", { name: "Alt text and caption" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByLabel("Alt text")).toHaveValue("Cat");
});
