import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// SPEC "Editor typography", marks hidden (U15).
const text = [
  "# Title",
  "",
  "A **bold** word and a [link](https://example.com) then target words here",
  "",
  "Some *italic* and `code` and ~~struck~~ and ==marked== text",
  "",
  "Last line",
].join("\n");

const settings = (hideSyntax: boolean) => ({ profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax });

async function open(page: Page, note = text, readOnly = false, hide = true): Promise<void> {
  await page.setViewportSize({ width: 900, height: 700 });
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: settings(hide) });
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: note, profile: "all", ...(readOnly ? { readOnly: "Locked in Finder" } : {}) });
  await page.locator(".cm-line").first().waitFor();
}

const lines = (page: Page) => page.locator(".cm-line").allTextContents();
const lineWith = (page: Page, words: string) => page.locator(".cm-line", { hasText: words }).first();

/** The middle of `words` on the page, found through the rendered text. Throws when nothing matches. */
async function pointAt(page: Page, words: string) {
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
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, left: rect.left };
    }
    throw new Error(`no text ${target}`);
  }, words);
}

const selected = (page: Page) => page.evaluate(() => getSelection()?.toString() ?? "");

/** The document as the page would save it, read through a copy of everything. */
async function copied(page: Page): Promise<string> {
  return page.evaluate(() => {
    const data = new DataTransfer();
    const event = new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: data });
    if (!event.clipboardData) Object.defineProperty(event, "clipboardData", { value: data });
    const content = document.querySelector(".cm-content");
    if (!content) throw new Error("no .cm-content");
    content.dispatchEvent(event);
    return data.getData("text/plain");
  });
}

test("marks hide on lines away from the caret, and the caret's line shows its own", async ({ page }) => {
  await open(page);
  expect(await lines(page)).toEqual([
    "# Title",
    "",
    "A bold word and a link then target words here",
    "",
    "Some italic and code and struck and marked text",
    "",
    "Last line",
  ]);
});

test("the formatting stays when the marks go", async ({ page }) => {
  await open(page);
  const style = (words: string) => page.evaluate((target) => {
    const content = document.querySelector(".cm-content");
    if (!content) throw new Error("no .cm-content");
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.textContent?.trim() !== target || !node.parentElement) continue;
      const read = getComputedStyle(node.parentElement);
      return { weight: read.fontWeight, style: read.fontStyle, decoration: read.textDecorationLine };
    }
    throw new Error(`no text ${target}`);
  }, words);
  expect((await style("bold")).weight).toBe("700");
  expect((await style("italic")).style).toBe("italic");
  expect((await style("struck")).decoration).toBe("line-through");
  expect((await style("link")).decoration).toBe("underline");
});

test("the arrow keys show a line's marks at once and hide the line they leave", async ({ page }) => {
  await open(page);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  expect((await lines(page)).slice(0, 3)).toEqual(["Title", "", "A **bold** word and a [link](https://example.com) then target words here"]);
});

test("a click waits to show marks, so the click's text holds still under the pointer", async ({ page }) => {
  await open(page);
  const before = await pointAt(page, "target");
  await page.mouse.click(before.x, before.y);
  expect((await pointAt(page, "target")).left).toBe(before.left);
  expect(await lineWith(page, "target").textContent()).toBe("A bold word and a link then target words here");
  await expect(lineWith(page, "target")).toHaveText("A **bold** word and a [link](https://example.com) then target words here", { timeout: 1500 });
});

test("a double-click on a word after a link selects that word", async ({ page }) => {
  await open(page);
  const point = await pointAt(page, "target");
  await page.mouse.dblclick(point.x, point.y);
  expect((await selected(page)).trim()).toBe("target");
});

test("a triple click on a hidden line selects the line", async ({ page }) => {
  await open(page);
  const point = await pointAt(page, "target");
  await page.mouse.click(point.x, point.y, { clickCount: 3 });
  expect(await selected(page)).toContain("then target words here");
});

test("a drag across a hidden line selects what it crossed", async ({ page }) => {
  await open(page);
  const from = await pointAt(page, "then");
  const to = await pointAt(page, "words");
  await page.mouse.move(from.left, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  expect(await selected(page)).toContain("then target");
});

test("typing straight after a click shows the marks and lands where the click did", async ({ page }) => {
  await open(page);
  const point = await pointAt(page, "target");
  await page.mouse.click(point.left, point.y);
  await page.keyboard.type("Z");
  expect(await lineWith(page, "Ztarget").textContent()).toBe("A **bold** word and a [link](https://example.com) then Ztarget words here");
});

test("an arrow key straight after a click ends the wait and shows the line it reaches", async ({ page }) => {
  await open(page);
  const point = await pointAt(page, "target");
  await page.mouse.click(point.x, point.y);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  expect(await lineWith(page, "italic").textContent()).toBe("Some *italic* and `code` and ~~struck~~ and ==marked== text");
});

test("a note that shrinks on disk during the wait keeps hiding marks", async ({ page }) => {
  // CodeMirror catches a plugin's exception, logs it and turns the plugin off.
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("CodeMirror plugin crashed")) errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await open(page);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+ArrowDown");
  const point = await pointAt(page, "Title");
  await page.mouse.click(point.x, point.y);
  expect(await receive(page, { type: "applyExternalText", id: "Note.md", text: "# Title\n\nA **short** note" })).toEqual({ applied: true });
  await expect(lineWith(page, "short")).toHaveText("A short note");
  expect(errors).toEqual([]);
});

test("a heading's text does not move when its marks come back", async ({ page }) => {
  await open(page, "Top line\n\n# Title\n\nBody");
  const hidden = await pointAt(page, "Title");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  expect(await lineWith(page, "Title").textContent()).toBe("# Title");
  expect((await pointAt(page, "Title")).left).toBe(hidden.left);
});

test("opening, scrolling, toggling and flushing a note saves nothing", async ({ page }) => {
  await open(page, Array.from({ length: 300 }, (_, at) => `Line **${at}** with [a link](https://example.com/${at})`).join("\n"));
  await page.locator(".cm-scroller").evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await page.waitForTimeout(100);
  await receive(page, { type: "setSettings", settings: settings(false) });
  await receive(page, { type: "setSettings", settings: settings(true) });
  await page.waitForTimeout(100);
  expect(await receive(page, { type: "flush" })).toBeNull();
  expect((await sent(page)).filter((message) => (message as { type: string }).type === "save")).toEqual([]);
});

test("a copy across hidden marks puts the source on the clipboard", async ({ page }) => {
  await open(page);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+a");
  expect(await copied(page)).toBe(text);
});

test("find shows a match inside a hidden link target, and hides it again on close", async ({ page }) => {
  // Find moves the caret to the first match, so the second line is the one only find keeps open.
  await open(page, "Start\n\n[one](https://example.com)\n\n[two](https://example.org)\n\nEnd");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+f");
  await page.keyboard.type("example");
  await expect(page.locator(".cm-find-match")).toHaveText(["example", "example"]);
  await expect(lineWith(page, "two")).toHaveText("[two](https://example.org)");
  await page.keyboard.press("Escape");
  await expect(lineWith(page, "two")).toHaveText("two");
  await expect(lineWith(page, "one")).toHaveText("[one](https://example.com)");
});

test("find highlights text inside a hidden span", async ({ page }) => {
  await open(page);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+f");
  await page.keyboard.type("italic");
  await expect(page.locator(".cm-find-match")).toHaveText("italic");
});

test("a read-only note hides marks the same way", async ({ page }) => {
  await open(page, text, true);
  expect((await lines(page))[2]).toBe("A bold word and a link then target words here");
});

test("turning it off shows every mark, and turning it on hides them again", async ({ page }) => {
  await open(page);
  await receive(page, { type: "setSettings", settings: settings(false) });
  await expect(lineWith(page, "target")).toHaveText("A **bold** word and a [link](https://example.com) then target words here");
  await receive(page, { type: "setSettings", settings: settings(true) });
  await expect(lineWith(page, "target")).toHaveText("A bold word and a link then target words here");
});

test("a note opened again takes the setting changed while it was closed", async ({ page }) => {
  await open(page);
  await receive(page, { type: "openDocument", id: "Other.md", epoch: 2, text: "Other", profile: "all" });
  await receive(page, { type: "setSettings", settings: settings(false) });
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 3, text, profile: "all" });
  await expect(lineWith(page, "target")).toHaveText("A **bold** word and a [link](https://example.com) then target words here");
});

test("with the setting off nothing hides", async ({ page }) => {
  await open(page, text, false, false);
  expect((await lines(page))[0]).toBe("# Title");
  expect((await lines(page))[2]).toContain("**bold**");
});

// M12b-P1-1: alt text and a link title can run onto a second line, and a plugin may not replace a
// line break. The note still has to render, with marks elsewhere hidden.
for (const [name, text] of [
  ["an image's alt text", "![a diagram of\nthe flow](flow.png)"],
  ["a link's title", '[docs](https://x.test "first\nsecond")'],
] as const) {
  test(`${name} on two lines leaves the note rendering and other marks hidden`, async ({ page }) => {
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    page.on("console", (message) => { if (message.type() === "error") failures.push(message.text()); });
    await open(page, `Top\n\n${text}\n\nA **bold** word\n`);
    await expect(page.locator(".cm-line").filter({ hasText: "bold" })).toHaveText("A bold word");
    expect(failures).toEqual([]);
  });
}
