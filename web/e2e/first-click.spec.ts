import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// WebKit scrolls toward the caret when the editor takes focus, and the caret of a note opened and
// then scrolled sits off screen, so the text moved a line under the pointer on the first click.
const settings = (hideSyntax: boolean) => ({ profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: true, hideSyntax });
const note = `${"Filler line\n\n".repeat(60)}A word to select here\n\n**bold** and more\n\n- [ ] a task\n\nLast line`;

async function openScrolled(page: Page, hide = false, text = note): Promise<void> {
  await page.setViewportSize({ width: 640, height: 300 });
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: settings(hide) });
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-scroller").evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await page.locator(".cm-line", { hasText: "more" }).waitFor();
  await page.waitForTimeout(150);
}

const scrollTop = (page: Page) => page.locator(".cm-scroller").evaluate((node) => node.scrollTop);

async function wordBox(page: Page, word: string) {
  return page.evaluate((target) => {
    const content = document.querySelector(".cm-content");
    if (!content) throw new Error("no .cm-content");
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(target) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + target.length);
      const { left, right, top, bottom } = range.getBoundingClientRect();
      return { left, right, y: (top + bottom) / 2 };
    }
    throw new Error(`no ${target} in the note`);
  }, word);
}

test("the first click after scrolling leaves the text where it is", async ({ page }) => {
  await openScrolled(page);
  const before = await scrollTop(page);
  const box = await wordBox(page, "word");
  await page.mouse.click(box.left + 2, box.y);
  await page.waitForTimeout(150);
  expect(await scrollTop(page)).toBe(before);
});

test("the first drag after scrolling selects the word it crossed", async ({ page }) => {
  await openScrolled(page);
  const box = await wordBox(page, "word");
  await page.mouse.move(box.left + 0.5, box.y);
  await page.mouse.down();
  await page.mouse.move(box.right - 0.5, box.y, { steps: 6 });
  await page.mouse.up();
  expect(await page.evaluate(() => String(window.getSelection()))).toBe("word");
});

test("with hidden syntax on, the first click puts the caret where the pointer was", async ({ page }) => {
  await openScrolled(page, true);
  const box = await wordBox(page, "more");
  await page.mouse.click(box.left + 0.5, box.y);
  await page.keyboard.type("X");
  await expect(page.locator(".cm-line", { hasText: "and Xmore" })).toHaveCount(1);
});

test("a first click on the last line in view lands where the pointer was, though marks come back there", async ({ page }) => {
  await openScrolled(page, true, `${"Filler line\n\n".repeat(60)}**bold** and more`);
  const box = await wordBox(page, "more");
  await page.mouse.click(box.left + 0.5, box.y);
  await page.keyboard.type("X");
  await expect(page.locator(".cm-line", { hasText: "and Xmore" })).toHaveCount(1);
});

for (const [name, focus] of [["first", false], ["later", true]] as const) {
  test(`a ${name} shift-click extends from the caret at the top of the note`, async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 300 });
    await openEditorPage(page);
    await receive(page, { type: "setSettings", settings: settings(false) });
    await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: note, profile: "all" });
    await page.locator(".cm-line").first().waitFor();
    if (focus) await page.locator(".cm-content").focus();
    await page.locator(".cm-scroller").evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await page.locator(".cm-line", { hasText: "more" }).waitFor();
    await page.waitForTimeout(150);
    const box = await wordBox(page, "word");
    await page.keyboard.down("Shift");
    await page.mouse.click(box.left + 0.5, box.y);
    await page.keyboard.up("Shift");
    await page.keyboard.type("X");
    await expect(page.locator(".cm-line", { hasText: "Filler" })).toHaveCount(0);
    await expect(page.locator(".cm-line", { hasText: "Xword to select" })).toHaveCount(1);
  });
}

test("a first click on a task box still toggles it", async ({ page }) => {
  await openScrolled(page, true);
  const box = page.locator(".cm-line", { hasText: "a task" }).getByRole("checkbox");
  await expect(box).toHaveAttribute("aria-checked", "false");
  await box.click();
  await expect(box).toHaveAttribute("aria-checked", "true");
});
