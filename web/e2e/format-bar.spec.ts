import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.601: native sends the selection popover's buttons as Settings' Format Bar arranges them.

const text = "# Harbour\n\nA word to select here\n";
const settings = { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: false };

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 640, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings });
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
}

/** Drags across a word, as a mouse selection shows the popover. Throws when the word is not there. */
async function drag(page: Page, words: string): Promise<void> {
  const box = await page.evaluate((target) => {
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
      return { left, right, top, bottom };
    }
    throw new Error(`no text ${target}`);
  }, words);
  const y = (box.top + box.bottom) / 2;
  await page.mouse.move(box.left + 0.5, y);
  await page.mouse.down();
  await page.mouse.move(box.right - 0.5, y, { steps: 6 });
  await page.mouse.up();
}

const popover = (page: Page) => page.getByRole("toolbar", { name: "Format" });
const names = (page: Page) => popover(page).getByRole("button").evaluateAll((buttons) => buttons.map((button) => [button.getAttribute("aria-label"), button.textContent]));

test("the popover draws the buttons native sends, in its order, and one hidden at first runs its command", async ({ page }) => {
  await open(page);
  await receive(page, { type: "formatBar", ids: ["editor.heading2", "editor.bold", "editor.bulletList"] });
  await drag(page, "word");
  await expect(popover(page)).toBeVisible();
  expect(await names(page)).toEqual([
    ["Heading 2", "H2"],
    ["Bold", "B"],
    ["Bullet list", "•"],
  ]);
  await popover(page).getByRole("button", { name: "Heading 2" }).click();
  // A flush with nothing changed answers null, so a click that changed nothing fails here on the text.
  expect(((await receive(page, { type: "flush" })) as { text: string } | null)?.text).toBe("# Harbour\n\n## A word to select here\n");
});

test("with no word from native the popover holds the five formats, and a later bar takes their place while it is open", async ({ page }) => {
  await open(page);
  await drag(page, "word");
  expect((await names(page)).map(([name]) => name)).toEqual(["Bold", "Italic", "Strikethrough", "Code", "Link"]);
  await receive(page, { type: "formatBar", ids: ["editor.italic"] });
  await expect(popover(page).getByRole("button")).toHaveCount(1);
  expect(await names(page)).toEqual([["Italic", "I"]]);
});
