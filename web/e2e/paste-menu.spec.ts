import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M15.5: after a rich paste, a menu under the caret offers Keep Formatting, Clean Markdown and
// Plain Text until the next edit, and a choice replaces the paste in one undo step.

async function openNote(page: Page, text: string): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all", selection: { anchor: text.length, head: text.length } });
  await page.locator(".cm-content").focus();
}

async function paste(page: Page, data: { html: string; plain: string }): Promise<void> {
  await page.evaluate(({ html, plain }) => {
    const target = document.querySelector(".cm-content");
    if (!target) throw new Error("no editor content to paste into");
    const transfer = new DataTransfer();
    transfer.setData("text/html", html);
    transfer.setData("text/plain", plain);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer });
    if (!event.clipboardData) Object.defineProperty(event, "clipboardData", { value: transfer });
    target.dispatchEvent(event);
  }, data);
}

const noteText = async (page: Page) => ((await receive(page, { type: "flush" })) as { text: string }).text;
const menu = (page: Page) => page.locator(".cm-paste-menu");

const html = '<h1>Trip</h1><p>Book <b>flights</b> and <i>hotels</i> on <a href="https://example.com">the site</a> <img alt="map" src="https://example.com/m.png"></p><ul><li><s>old</s> plan</li></ul>';
const plain = "Trip\nBook flights and hotels on the site\nold plan";
const before = "Start\n\n";
const keep = "# Trip\n\nBook **flights** and *hotels* on [the site](https://example.com) ![map](https://example.com/m.png)\n\n- ~~old~~ plan";
const clean = "# Trip\n\nBook flights and hotels on [the site](https://example.com) map\n\n- old plan";

test("a rich paste shows the menu under the caret with Keep Formatting chosen, and Plain Text replaces it in one undo step", async ({ page }) => {
  await openNote(page, before);
  await paste(page, { html, plain });
  await expect(menu(page).getByRole("button")).toHaveText(["Keep Formatting", "Clean Markdown", "Plain Text"]);
  await expect(menu(page).locator('[aria-pressed="true"]')).toHaveText("Keep Formatting");
  expect(await noteText(page)).toBe(before + keep);
  // CodeMirror draws the caret on its next frame, which a loaded machine can put after this read.
  await expect(page.locator(".cm-cursor").first()).toBeAttached();
  const caret = await page.evaluate(() => {
    const cursor = document.querySelector(".cm-cursor")?.getBoundingClientRect();
    const shown = document.querySelector(".cm-paste-menu")?.getBoundingClientRect();
    if (!cursor || !shown) throw new Error("no caret or menu to measure");
    return { below: shown.top >= cursor.bottom - 1 };
  });
  expect(caret.below).toBe(true);
  await menu(page).getByRole("button", { name: "Plain Text" }).click();
  expect(await noteText(page)).toBe(before + plain);
  // The menu stays with the new reading chosen, so another choice replaces it (M15.F3).
  await expect(menu(page).locator('[aria-pressed="true"]')).toHaveText("Plain Text");
  await menu(page).getByRole("button", { name: "Clean Markdown" }).click();
  expect(await noteText(page)).toBe(before + clean);
  await expect(menu(page).locator('[aria-pressed="true"]')).toHaveText("Clean Markdown");
  await page.keyboard.press("Meta+z");
  expect(await noteText(page)).toBe(before);
});

test("Clean Markdown keeps headings, lists and links and drops emphasis, strikethrough and images", async ({ page }) => {
  await openNote(page, before);
  await paste(page, { html, plain });
  await menu(page).getByRole("button", { name: "Clean Markdown" }).click();
  expect(await noteText(page)).toBe(before + clean);
});

test("the next edit or Esc closes the menu and keeps the paste", async ({ page }) => {
  await openNote(page, before);
  await paste(page, { html, plain });
  await expect(menu(page)).toHaveCount(1);
  await page.keyboard.type("!");
  await expect(menu(page)).toHaveCount(0);
  expect(await noteText(page)).toBe(`${before + keep}!`);
  await paste(page, { html, plain });
  await expect(menu(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
});

test("a paste right after typing is its own undo step, so one undo after a choice keeps the typing", async ({ page }) => {
  await openNote(page, before);
  await page.keyboard.type("x");
  await paste(page, { html, plain });
  await menu(page).getByRole("button", { name: "Plain Text" }).click();
  expect(await noteText(page)).toBe(`${before}x${plain}`);
  await page.keyboard.press("Meta+z");
  expect(await noteText(page)).toBe(`${before}x`);
});
