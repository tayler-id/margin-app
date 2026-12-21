import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.39: the editor's clicks and marks that earlier reviews passed on.

const settings = { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: false };

async function open(page: Page, text: string, extra: Record<string, unknown> = {}, caret?: number): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: { ...settings, ...extra } });
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all", ...(caret === undefined ? {} : { selection: { anchor: caret, head: caret } }) });
  await page.locator(".cm-line").first().waitFor();
}

const flushed = async (page: Page) => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;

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

// M12b-P2-1: a secondary click asks for a menu, not a change.
test("a right-click or a Control-click on a task's box leaves the task, and a plain click still toggles it", async ({ page }) => {
  // The caret's own line shows its marks, so it waits on the line below.
  await open(page, "- [ ] call the pier\n\nText\n", { hideSyntax: true }, 25);
  const box = page.locator(".cm-task-box");
  await box.click({ button: "right" });
  expect(await flushed(page)).toBeNull();
  await box.click({ modifiers: ["Control"] });
  expect(await flushed(page)).toBeNull();
  await box.click();
  expect(await flushed(page)).toBe("- [x] call the pier\n\nText\n");
});

// M6-P2-5: the preview draws on the next frame, so a click can land on a box whose line has moved.
test("a click on a preview box drawn before the note changed toggles nothing, and one drawn after toggles its task", async ({ page }) => {
  await open(page, "- [ ] a\n- [ ] b\n");
  await receive(page, { type: "setMode", mode: "split" });
  await expect(page.locator(".preview input[type=checkbox]")).toHaveCount(2);
  await page.evaluate(() => {
    const margin = (window as unknown as { margin: { receive(message: unknown): unknown } }).margin;
    void margin.receive({ type: "applyExternalText", id: "Note.md", text: "- [ ] b\n" });
    const box = document.querySelector(".preview input[type=checkbox]");
    if (!(box instanceof HTMLElement)) throw new Error("no preview box");
    box.click();
  });
  await expect(page.locator(".preview input[type=checkbox]")).toHaveCount(1);
  expect(await flushed(page)).toBeNull();
  await page.locator(".preview input[type=checkbox]").click();
  expect(await flushed(page)).toBe("- [x] b\n");
});

// M12b-P3-2: a slash and a space is writing, such as "either / or", not a command.
test("a slash followed by a space opens no list, so Return makes a new line", async ({ page }) => {
  await open(page, "");
  await page.locator(".cm-content").focus();
  await page.keyboard.type("either / h");
  await page.waitForTimeout(150);
  await expect(page.locator(".cm-tooltip-autocomplete")).toHaveCount(0);
  await page.keyboard.press("Enter");
  expect(await flushed(page)).toBe("either / h\n");
});

// M12b-P2-4: Bold across a fenced block would write marks through code.
test("a selection from a paragraph above a fenced block to one below it shows no format bar", async ({ page }) => {
  await open(page, "Above the code.\n\n```\nlet x = 1\n```\n\nBelow the code.\n");
  const from = await boxOf(page, "Above");
  const to = await boxOf(page, "Below");
  await page.mouse.move(from.left + 1, (from.top + from.bottom) / 2);
  await page.mouse.down();
  await page.mouse.move(to.right - 1, (to.top + to.bottom) / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  await expect(page.getByRole("toolbar", { name: "Format" })).toBeHidden();
});

// M17-P3-1: a block widget sits after its block's last line and not on one, so the line's dimming missed it.
test("in Focus Mode a base's table under a block the caret is not in steps back with its lines", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await page.evaluate(() => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => (message.type === "evaluateBase" ? Promise.resolve({ rows: [], unreadable: [] }) : previous(message));
  });
  await receive(page, { type: "setSettings", settings: { ...settings, focusMode: true } });
  const base = "views:\n  - type: table\n    name: Open work\n";
  await receive(page, { type: "openDocument", id: "Work.md", epoch: 1, text: `# Work\n\n\`\`\`base\n${base}\`\`\`\n\nAfter.\n`, profile: "all" });
  await page.locator(".cm-content").focus();
  const opacity = () =>
    page.getByRole("region", { name: "Open work" }).first().evaluate((region) => {
      let node: Element | null = region;
      while (node && node.parentElement && !node.parentElement.classList.contains("cm-content")) node = node.parentElement;
      if (!node) throw new Error("the base is not in the editor");
      return getComputedStyle(node).opacity;
    });
  await expect.poll(opacity).toBe("0.4");
});

// M12b-P2-3: an image added after the note opened shows once its line is drawn again. WebKit here has
// no margin-file handler, so each image's URL is pointed at a route this test answers, as the image spec does.
test("an image that was not there is looked for again once three seconds have passed and the note changes", async ({ page }) => {
  let served = false;
  let asked = 0;
  await page.addInitScript(() => {
    const property = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    if (!property?.set || !property.get) throw new Error("no src property");
    const { get, set } = property;
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      get() {
        return get.call(this);
      },
      set(value: string) {
        set.call(this, value.replace("margin-file:///", `${location.origin}/__files/`));
      },
    });
  });
  await open(page, "![](cat.png)\n\nText.\n");
  const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.route("https://margin.test/__files/**", (route) => {
    asked += 1;
    return served ? route.fulfill({ status: 200, contentType: "image/png", body: pixel }) : route.fulfill({ status: 404 });
  });
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 2, text: "![](cat.png)\n\nText.\n", profile: "all" });
  await expect(page.locator(".cm-image-missing")).toBeVisible();
  served = true;
  // Within the three seconds an edit draws the line again from what the first try found.
  await page.locator(".cm-line", { hasText: "Text." }).click();
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await expect(page.locator(".cm-image-missing")).toBeVisible();
  expect(asked).toBe(1);
  await page.waitForTimeout(3200);
  await page.keyboard.type("!");
  await expect(page.locator(".cm-image img")).toBeVisible();
  expect(asked).toBe(2);
  await expect(page.locator(".cm-image-missing")).toHaveCount(0);
});
