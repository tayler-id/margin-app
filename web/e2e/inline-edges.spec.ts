import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.5: with marks hidden, a click at the edge of a link, a code span or an image is a click
// outside it, so what is typed next lands outside it too.

const text = ["# Title", "", "A [link](https://example.com) then", "", "Some `code` here", "", "An ![alt text](missing.png) image", "", "Bold **strong** words", "", "Last line"].join("\n");
const settings = { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: true };

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 900, height: 700 });
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings });
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
}

/** Where `words` is drawn: its left and right edges and its middle height. Throws when nothing matches. */
async function drawn(page: Page, words: string): Promise<{ left: number; right: number; y: number }> {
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
      const rect = range.getBoundingClientRect();
      return { left: rect.left, right: rect.right, y: rect.top + rect.height / 2 };
    }
    throw new Error(`no text ${target}`);
  }, words);
}

/** Clicks one point inside an edge of `words`, types X, and gives the line it landed on once its marks show. */
async function typedAt(page: Page, words: string, edge: "left" | "right" | "middle", line: string): Promise<string> {
  await open(page);
  const at = await drawn(page, words);
  const x = edge === "left" ? at.left + 1 : edge === "right" ? at.right - 1 : (at.left + at.right) / 2;
  await page.mouse.click(x, at.y);
  await page.keyboard.type("X");
  return (await page.locator(".cm-line", { hasText: line }).first().textContent()) ?? "";
}

test("a click at either edge of a link is outside the link, and one inside it is inside", async ({ page }) => {
  expect(await typedAt(page, "link", "right", "then")).toBe("A [link](https://example.com)X then");
  expect(await typedAt(page, "link", "left", "then")).toBe("A X[link](https://example.com) then");
  expect(await typedAt(page, "link", "middle", "then")).toBe("A [liXnk](https://example.com) then");
});

test("a click at either edge of a code span is outside its backticks", async ({ page }) => {
  expect(await typedAt(page, "code", "right", "here")).toBe("Some `code`X here");
  expect(await typedAt(page, "code", "left", "here")).toBe("Some X`code` here");
  expect(await typedAt(page, "code", "middle", "here")).toBe("Some `coXde` here");
});

test("a click at either edge of bold text is outside its marks", async ({ page }) => {
  expect(await typedAt(page, "strong", "right", "words")).toBe("Bold **strong**X words");
  expect(await typedAt(page, "strong", "left", "words")).toBe("Bold X**strong** words");
});

test("an image is hidden whole, so a click where it stands is on one side of it or the other and never in it", async ({ page }) => {
  // The line also draws a label for an image it cannot find, which is no part of the note.
  const line = (await typedAt(page, "An ", "right", "image")).replace("Image not found missing.png", "");
  expect(["An X![alt text](missing.png) image", "An ![alt text](missing.png)X image"]).toContain(line);
});

test("on a line that shows its marks, a click between the text and its mark stays where it is", async ({ page }) => {
  await open(page);
  // A first click on the line shows its marks once the wait for a second click is over.
  const then = await drawn(page, "then");
  await page.mouse.click(then.left + 2, then.y);
  await expect(page.locator(".cm-line", { hasText: "then" }).first()).toHaveText("A [link](https://example.com) then");
  await page.waitForTimeout(700);
  const link = await drawn(page, "link");
  await page.mouse.click(link.right - 1, link.y);
  await page.keyboard.type("X");
  await expect(page.locator(".cm-line", { hasText: "then" }).first()).toHaveText("A [linkX](https://example.com) then");
});

test("a double-click on a link's word selects the word and is not moved", async ({ page }) => {
  await open(page);
  const link = await drawn(page, "link");
  await page.mouse.dblclick((link.left + link.right) / 2, link.y);
  expect(await page.evaluate(() => getSelection()?.toString() ?? "")).toBe("link");
});

test("a shift-click that ends at an edge extends the selection to there and is not moved", async ({ page }) => {
  await open(page);
  const last = await drawn(page, "Last line");
  await page.mouse.click(last.left + 2, last.y);
  const link = await drawn(page, "link");
  await page.keyboard.down("Shift");
  await page.mouse.click(link.right - 1, link.y);
  await page.keyboard.up("Shift");
  // From the end of the link's text down to the caret on the last line.
  const picked = await page.evaluate(() => getSelection()?.toString() ?? "");
  expect(picked.startsWith("](https://example.com) then") || picked.startsWith(" then")).toBe(true);
  expect(picked).toContain("Some");
});
