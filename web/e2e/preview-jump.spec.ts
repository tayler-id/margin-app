import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.3: a double-click in the preview goes to that place in the source, and Show in Preview goes
// back. The page asks native for the editor or the preview, and native answers with setMode.

type Sent = { type: string; [key: string]: unknown };
const filler = Array.from({ length: 40 }, (_, at) => `Paragraph ${at + 1} of filler.\n`).join("\n");
const note = "# Title\n\nAlpha beta and *beta* again.\n\n" + filler + "\nNear the end, a *target* word.\n\n[A link](https://example.test) and more.\n";

async function open(page: Page, mode: "edit" | "split" | "preview", extra: Record<string, unknown> = {}): Promise<() => Promise<string>> {
  await page.setViewportSize({ width: 900, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Plan.md", epoch: 1, text: note, profile: "all", ...extra });
  await receive(page, { type: "setMode", mode });
  // Preview mode hides the editor, so each mode waits for what it shows.
  if (mode !== "preview") await page.locator(".cm-line").first().waitFor();
  if (mode !== "edit") await expect(page.locator("article.preview p").first()).toBeVisible();
  let last = note;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: Sent[] }).__sent.filter((message) => message.type === wanted), type);
const preview = (page: Page) => page.locator("article.preview");

test("in split mode a double-click on a word in the preview puts the caret at that word in the source, and the editor takes the keys", async ({ page }) => {
  const text = await open(page, "split");
  // The word in italics is the second beta of its paragraph, in the preview and in the source.
  await preview(page).locator("em", { hasText: "beta" }).dblclick();
  await expect(page.locator(".cm-content")).toBeFocused();
  await page.keyboard.type("X");
  expect(await text()).toContain("Alpha beta and *Xbeta* again.");
  expect(await sent(page, "showMode")).toEqual([]);
});

test("in preview mode the double-click asks native for the editor, and the caret is at the word when it shows", async ({ page }) => {
  const text = await open(page, "preview");
  await preview(page).locator("em", { hasText: "target" }).scrollIntoViewIfNeeded();
  await preview(page).locator("em", { hasText: "target" }).dblclick();
  await expect.poll(() => sent(page, "showMode")).toEqual([{ type: "showMode", mode: "edit" }]);
  await receive(page, { type: "setMode", mode: "edit" });
  await expect(page.locator(".cm-content")).toBeFocused();
  // The word was far down the note, and the editor shows it.
  await expect(page.locator(".cm-line", { hasText: "Near the end" })).toBeInViewport();
  await page.keyboard.type("X");
  expect(await text()).toContain("Near the end, a *Xtarget* word.");
});

test("a double-click on a link is the link's, and no jump", async ({ page }) => {
  await open(page, "preview");
  await preview(page).locator("a", { hasText: "A link" }).scrollIntoViewIfNeeded();
  await preview(page).locator("a", { hasText: "A link" }).dblclick();
  await page.waitForTimeout(200);
  expect(await sent(page, "showMode")).toEqual([]);
});

test("Show in Preview from the editor alone asks native for the preview, and the caret's block is in view when it shows", async ({ page }) => {
  await open(page, "edit", { selection: { anchor: note.indexOf("Near the end") + 3, head: note.indexOf("Near the end") + 3 } });
  await page.locator(".cm-content").focus();
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Show in preview");
  await page.keyboard.press("Enter");
  await expect.poll(() => sent(page, "showMode")).toEqual([{ type: "showMode", mode: "preview" }]);
  await receive(page, { type: "setMode", mode: "preview" });
  await expect(preview(page).locator("p", { hasText: "Near the end" })).toBeInViewport();
});

test("Show in Preview in split mode scrolls the preview to the caret's block and asks native for nothing", async ({ page }) => {
  await open(page, "split");
  await expect(preview(page).locator("p", { hasText: "Near the end" })).not.toBeInViewport();
  await receive(page, { type: "openDocument", id: "Plan.md", epoch: 2, text: note, profile: "all", selection: { anchor: note.indexOf("Near the end") + 3, head: note.indexOf("Near the end") + 3 } });
  await expect(preview(page).locator("p").first()).toBeVisible();
  // The caret is far down the note, and the preview is scrolled back to its top, away from the caret's block.
  await page.evaluate(() => {
    const scroller = document.querySelector("article.preview");
    if (scroller) scroller.scrollTop = 0;
  });
  await expect(preview(page).locator("p", { hasText: "Near the end" })).not.toBeInViewport();
  await receive(page, { type: "runCommand", name: "editor.showInPreview" });
  await expect(preview(page).locator("p", { hasText: "Near the end" })).toBeInViewport();
  expect(await sent(page, "showMode")).toEqual([]);
});
