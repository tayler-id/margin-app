import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.34: Start Presentation shows the open note as slides over the panel.

const note = "# Harbour\n\nThe plan.\n\n---\n\n## Sizes\n\nForty ![](pier.png) and $x^2$.\n\n---\n\n## Light\n\nLow.\n";

async function open(page: Page, caret = 0, text = note): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Notes/Harbour.md", epoch: 4, text, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

async function present(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Start Presentation");
  await page.keyboard.press("Enter");
}

const slides = (page: Page) => page.getByRole("dialog", { name: "Presentation" });
const count = (page: Page) => slides(page).locator(".slide-count");
const slide = (page: Page) => slides(page).locator(".slide");

test("the first slide shows with its number and the count", async ({ page }) => {
  await open(page);
  await present(page);
  await expect(count(page)).toHaveText("1 / 3");
  await expect(slide(page).locator("h1")).toHaveText("Harbour");
  await expect(slide(page).locator("h1")).toBeVisible();
  await expect(slide(page)).not.toContainText("Sizes");
  const box = await slide(page).boundingBox();
  expect(box && box.width / box.height).toBeCloseTo(16 / 9, 1);
  const family = (element: Element) => getComputedStyle(element).fontFamily;
  expect(await count(page).evaluate(family), "the count in the slide's own face").toBe(await slide(page).evaluate(family));
});

test("each key moves as the box says, and stops at the ends", async ({ page }) => {
  await open(page);
  await present(page);
  const steps: [string, string][] = [
    ["ArrowRight", "2 / 3"],
    ["Space", "3 / 3"],
    ["Space", "3 / 3"],
    ["ArrowLeft", "2 / 3"],
    ["Shift+Space", "1 / 3"],
    ["ArrowLeft", "1 / 3"],
    ["End", "3 / 3"],
    ["Home", "1 / 3"],
    ["PageDown", "2 / 3"],
    ["PageUp", "1 / 3"],
  ];
  for (const [key, shown] of steps) {
    await page.keyboard.press(key);
    await expect(count(page), key).toHaveText(shown);
  }
  await expect(slide(page).locator("h1")).toHaveText("Harbour");
});

test("the presentation opens on the slide that holds the caret", async ({ page }) => {
  await open(page, note.indexOf("Low"));
  await present(page);
  await expect(count(page)).toHaveText("3 / 3");
  await expect(slide(page).locator("h2")).toHaveText("Light");
});

test("a slide draws its picture from beside the note and its math", async ({ page }) => {
  await open(page, note.indexOf("Forty"));
  await present(page);
  await expect(slide(page).locator("img")).toHaveAttribute("src", "margin-file:///Notes/pier.png");
  await expect(slide(page).locator(".katex")).toHaveCount(1, { timeout: 5000 });
});

test("Escape leaves with the caret where it was, and the keys never reached the note", async ({ page }) => {
  await open(page, note.indexOf("The plan.") + 3);
  await present(page);
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(slides(page)).toHaveCount(0);
  await page.keyboard.type("X");
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  expect(flushed?.text).toBe(note.replace("The plan.", "TheX plan."));
});

test("the close button leaves too", async ({ page }) => {
  await open(page);
  await present(page);
  await slides(page).getByRole("button", { name: "Close presentation" }).click();
  await expect(slides(page)).toHaveCount(0);
});

test("a note with nothing to present says so", async ({ page }) => {
  await open(page, 0, "---\ntitle: Empty\n---\n\n");
  await present(page);
  await expect(page.locator(".toast")).toHaveText("This note has nothing to present.");
  await expect(slides(page)).toHaveCount(0);
});
