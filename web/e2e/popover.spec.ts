import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "Editor typography", selection popover (U18).
const text = "First line of text\n\nA word to select here\n\n`code` and more\n\nLast line";

const settings = (hideSyntax: boolean) => ({ profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax });

async function open(page: Page, note = text, options: { readOnly?: string; hide?: boolean; height?: number } = {}): Promise<void> {
  await page.setViewportSize({ width: 640, height: options.height ?? 600 });
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: settings(options.hide ?? false) });
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: note, profile: "all", ...(options.readOnly ? { readOnly: options.readOnly } : {}) });
  await page.locator(".cm-line").first().waitFor();
}

const popover = (page: Page) => page.getByRole("toolbar", { name: "Format" });
const button = (page: Page, name: string) => popover(page).getByRole("button", { name });
const line = (page: Page, words: string) => page.locator(".cm-line", { hasText: words }).first();

/** A word's box on the page. Throws when the word is not there. */
async function boxOf(page: Page, words: string) {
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
      return { left, right, top, bottom };
    }
    throw new Error(`no text ${target}`);
  }, words);
}

async function drag(page: Page, words: string): Promise<void> {
  const box = await boxOf(page, words);
  const y = (box.top + box.bottom) / 2;
  await page.mouse.move(box.left + 0.5, y);
  await page.mouse.down();
  await page.mouse.move(box.right - 0.5, y, { steps: 6 });
  await page.mouse.up();
}

test("a drag across a word shows the five buttons", async ({ page }) => {
  await open(page);
  await drag(page, "word");
  await expect(popover(page)).toBeVisible();
  await expect(popover(page).getByRole("button")).toHaveCount(5);
  for (const name of ["Bold", "Italic", "Strikethrough", "Code", "Link"]) await expect(button(page, name)).toBeVisible();
});

test("a double-click shows it too", async ({ page }) => {
  await open(page);
  const box = await boxOf(page, "word");
  await page.mouse.dblclick((box.left + box.right) / 2, (box.top + box.bottom) / 2);
  await expect(popover(page)).toBeVisible();
});

test("Bold wraps the word, its button shows chosen, and one ⌘Z undoes it", async ({ page }) => {
  await open(page);
  await drag(page, "word");
  await button(page, "Bold").click();
  await expect(line(page, "word")).toHaveText("A **word** to select here");
  await expect(button(page, "Bold")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Meta+z");
  await expect(line(page, "word")).toHaveText("A word to select here");
});

for (const [name, wrapped] of [
  ["Italic", "A *word* to select here"],
  ["Strikethrough", "A ~~word~~ to select here"],
  ["Code", "A `word` to select here"],
] as const) {
  test(`${name} runs its format`, async ({ page }) => {
    await open(page);
    await drag(page, "word");
    await button(page, name).click();
    await expect(line(page, "word")).toHaveText(wrapped);
  });
}

test("Link runs the link command", async ({ page }) => {
  await open(page);
  await drag(page, "word");
  await button(page, "Link").click();
  await expect(line(page, "word")).toContainText("[word](");
});

test("a selection already bold shows Bold chosen, and pressing it takes the format off", async ({ page }) => {
  await open(page, "A **word** here");
  await drag(page, "word");
  await expect(button(page, "Bold")).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "Italic")).toHaveAttribute("aria-pressed", "false");
  await button(page, "Bold").click();
  await expect(line(page, "word")).toHaveText("A word here");
  await expect(button(page, "Bold")).toHaveAttribute("aria-pressed", "false");
});

test("a keyboard selection shows no popover", async ({ page }) => {
  await open(page);
  await page.locator(".cm-content").focus();
  for (let at = 0; at < 4; at += 1) await page.keyboard.press("Shift+ArrowRight");
  await page.waitForTimeout(100);
  await expect(popover(page)).toBeHidden();
});

test("a mouse up with no press in the text does not show one for a keyboard selection", async ({ page }) => {
  await open(page);
  await page.locator(".cm-content").focus();
  for (let at = 0; at < 4; at += 1) await page.keyboard.press("Shift+ArrowRight");
  await page.evaluate(() => document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true })));
  await page.waitForTimeout(100);
  await expect(popover(page)).toBeHidden();
});

test("a plain click shows no popover", async ({ page }) => {
  await open(page);
  const box = await boxOf(page, "word");
  await page.mouse.click(box.left + 2, (box.top + box.bottom) / 2);
  await page.waitForTimeout(100);
  await expect(popover(page)).toBeHidden();
});

test("a selection inside inline code shows no popover", async ({ page }) => {
  await open(page);
  await drag(page, "code");
  await page.waitForTimeout(100);
  await expect(popover(page)).toBeHidden();
});

test("a read-only note shows no popover", async ({ page }) => {
  await open(page, text, { readOnly: "Locked in Finder" });
  await drag(page, "word");
  await page.waitForTimeout(100);
  await expect(popover(page)).toBeHidden();
});

test("a key press hides it", async ({ page }) => {
  await open(page);
  await drag(page, "word");
  await expect(popover(page)).toBeVisible();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(popover(page)).toBeHidden();
});

test("Esc hides it and stops there, so the panel stays open", async ({ page }) => {
  await open(page);
  await page.evaluate(() =>
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") (window as unknown as { escapeStopped: boolean }).escapeStopped = event.defaultPrevented;
    }),
  );
  await drag(page, "word");
  await expect(popover(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popover(page)).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as { escapeStopped?: boolean }).escapeStopped)).toBe(true);
  expect(await page.evaluate(() => getSelection()?.toString().trim())).toBe("word");
});

test("Esc with no popover still reaches native", async ({ page }) => {
  await open(page);
  await page.evaluate(() =>
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") (window as unknown as { escapeStopped: boolean }).escapeStopped = event.defaultPrevented;
    }),
  );
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => (window as unknown as { escapeStopped?: boolean }).escapeStopped)).toBe(false);
});

test("a click that collapses the selection hides it", async ({ page }) => {
  await open(page);
  await drag(page, "word");
  await expect(popover(page)).toBeVisible();
  const box = await boxOf(page, "Last");
  await page.mouse.click(box.left + 2, (box.top + box.bottom) / 2);
  await expect(popover(page)).toBeHidden();
});

test("a blur hides it", async ({ page }) => {
  await open(page);
  await drag(page, "word");
  await expect(popover(page)).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect(popover(page)).toBeHidden();
});

test("it sits in the right place when the editor starts lower on the page", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    document.body.style.paddingTop = "50px";
    document.body.style.boxSizing = "border-box";
  });
  await page.waitForTimeout(50);
  await drag(page, "select");
  await expect(popover(page)).toBeVisible();
  const word = await boxOf(page, "select");
  const box = await popover(page).boundingBox();
  if (!box) throw new Error("no popover");
  expect(word.top - (box.y + box.height)).toBeCloseTo(8, 0);
});

test("a scroll hides it", async ({ page }) => {
  await open(page, `${"Filler line\n\n".repeat(60)}A word to select here`, { height: 300 });
  await page.locator(".cm-scroller").evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await line(page, "word").waitFor();
  await drag(page, "word");
  await expect(popover(page)).toBeVisible();
  await page.locator(".cm-scroller").evaluate((node) => {
    node.scrollTop -= 60;
  });
  await expect(popover(page)).toBeHidden();
});

test("a scroll event that moved nothing leaves it open", async ({ page }) => {
  await open(page, `${"Filler line\n\n".repeat(60)}A word to select here`, { height: 300 });
  await page.locator(".cm-scroller").evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await line(page, "word").waitFor();
  await drag(page, "word");
  await expect(popover(page)).toBeVisible();
  await page.locator(".cm-scroller").evaluate((node) => node.dispatchEvent(new Event("scroll")));
  await page.waitForTimeout(100);
  await expect(popover(page)).toBeVisible();
});

test("it sits 8 px above the selection, centered on it", async ({ page }) => {
  await open(page);
  await drag(page, "select");
  await expect(popover(page)).toBeVisible();
  const word = await boxOf(page, "select");
  const box = await popover(page).boundingBox();
  if (!box) throw new Error("no popover");
  expect(word.top - (box.y + box.height)).toBeCloseTo(8, 0);
  expect(box.x + box.width / 2).toBeCloseTo((word.left + word.right) / 2, 0);
});

test("it goes below a selection at the top of the editor", async ({ page }) => {
  await open(page, "A word on the first line\n\nMore");
  await page.locator(".cm-content").evaluate((node) => {
    node.style.paddingTop = "0";
  });
  await page.waitForTimeout(50);
  await drag(page, "word");
  await expect(popover(page)).toBeVisible();
  const word = await boxOf(page, "word");
  const box = await popover(page).boundingBox();
  if (!box) throw new Error("no popover");
  expect(box.y - word.bottom).toBeCloseTo(8, 0);
});

test("its buttons are 28 by 26 with neutral chosen surfaces", async ({ page }) => {
  await open(page, "A **word** here");
  await drag(page, "word");
  const box = await button(page, "Italic").boundingBox();
  expect([box?.width, box?.height]).toEqual([28, 26]);
  const fill = await button(page, "Bold").evaluate((node) => getComputedStyle(node).backgroundColor);
  const [red, green, blue] = fill.match(/[\d.]+/g)?.map(Number) ?? [];
  expect([red, green]).toEqual([blue, blue]);
  const surface = await popover(page).evaluate((node) => getComputedStyle(node).backgroundColor);
  expect(surface).toBe("rgb(255, 255, 255)");
});

test("holding the pointer on a button for 400 ms names it with keycaps", async ({ page }) => {
  await open(page);
  await drag(page, "word");
  await expect(popover(page)).toBeVisible();
  await button(page, "Bold").hover();
  const tip = page.locator(".cm-popover-tip");
  await expect(tip).toBeHidden();
  await expect(tip).toBeVisible({ timeout: 900 });
  await expect(tip).toHaveText("Bold⌘B");
  await expect(tip.locator(".keycap")).toHaveText(["⌘", "B"]);
  await page.mouse.move(4, 4);
  await expect(tip).toBeHidden();
});

test("with hidden syntax on, it follows the text when the marks come back", async ({ page }) => {
  await open(page, "Start\n\nA **bold** and [link](https://example.com) then target here\n\nEnd", { hide: true });
  await drag(page, "target");
  await expect(popover(page)).toBeVisible();
  const before = await popover(page).boundingBox();
  await expect(line(page, "target")).toContainText("https://example.com", { timeout: 1500 });
  await expect
    .poll(async () => {
      const word = await boxOf(page, "target");
      const box = await popover(page).boundingBox();
      return box ? Math.round(box.x + box.width / 2 - (word.left + word.right) / 2) : 999;
    })
    .toBeLessThanOrEqual(1);
  expect((await popover(page).boundingBox())?.x).not.toBe(before?.x);
});
