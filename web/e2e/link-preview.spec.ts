import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.23: holding ⌘ over a link to a note in the editor shows that note in a popover, and in the
// preview resting on the link is enough.

const plan = "# Plan\n\nIntro words.\n\n## Light\n\nBright words.\n";

async function open(page: Page, text: string): Promise<void> {
  await openEditorPage(page);
  await page.evaluate((planText) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; target?: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "peekLink") return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      const [name, heading] = (message.target ?? "").split("#");
      if (name === "Plan" || name === "Plan.md") return Promise.resolve({ id: "Plan.md", title: "Plan", text: planText, ...(heading ? { heading } : {}) });
      if (name === "Slow") return new Promise((resolve) => setTimeout(() => resolve({ id: "Slow.md", title: "Slow", text: planText }), 400));
      return Promise.resolve({ problem: `No note is named ${name}.` });
    };
  }, plan);
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text, profile: "all" });
}

async function pointAt(page: Page, needle: string, root = ".cm-content"): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ({ needle, root }) => {
      const holder = document.querySelector(root);
      if (!holder) throw new Error(`no ${root}`);
      const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.textContent?.indexOf(needle) ?? -1;
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at + 1);
        range.setEnd(node, at + 2);
        const box = range.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      }
      throw new Error(`no text node holds ${needle}`);
    },
    { needle, root },
  );
}

const popover = (page: Page) => page.locator(".link-preview");
const asked = async (page: Page) => (await sent(page)).filter((m) => (m as { type: string }).type === "peekLink");

test("⌘ held over a wikilink shows its note from the heading it names, and letting go of ⌘ closes it", async ({ page }) => {
  await open(page, "Start here.\n\nsee [[Plan#Light]] now\n");
  const { x, y } = await pointAt(page, "Plan#Light");
  await page.mouse.move(x, y);
  await page.keyboard.down("Meta");
  await expect(popover(page)).toBeVisible();
  await expect(popover(page).locator(".link-preview-title")).toHaveText("Plan");
  await expect(popover(page)).toContainText("Bright words.");
  await expect(popover(page)).not.toContainText("Intro words.");
  await page.mouse.move(x + 1, y);
  await page.waitForTimeout(100);
  expect(await asked(page)).toEqual([{ type: "peekLink", wikilink: true, target: "Plan#Light" }]);
  await page.keyboard.up("Meta");
  await expect(popover(page)).toHaveCount(0);
});

test("with ⌘ held the pointer can move off the link into the popover, which stays", async ({ page }) => {
  await open(page, "Start here.\n\nsee [[Plan]] now\n\nmore lines\n\nand more\n");
  const { x, y } = await pointAt(page, "Plan");
  await page.mouse.move(x, y);
  await page.keyboard.down("Meta");
  await expect(popover(page)).toContainText("Intro words.");
  const box = await popover(page).boundingBox();
  if (!box) throw new Error("the popover has no box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
  await page.waitForTimeout(400);
  await expect(popover(page)).toContainText("Intro words.");
  await page.keyboard.up("Meta");
  await expect(popover(page)).toHaveCount(0);
});

test("⌘-click on the link opens its note as before, and the popover closes", async ({ page }) => {
  await open(page, "Start here.\n\nsee [[Plan]] now\n");
  const { x, y } = await pointAt(page, "Plan");
  await page.mouse.move(x, y);
  await page.keyboard.down("Meta");
  await expect(popover(page)).toContainText("Intro words.");
  await page.mouse.down();
  await page.mouse.up();
  await expect(popover(page)).toHaveCount(0);
  await page.keyboard.up("Meta");
  expect((await sent(page)).filter((m) => (m as { type: string }).type === "openWikiLink")).toEqual([{ type: "openWikiLink", target: "Plan", create: true }]);
});

test("a reply that comes after the pointer moved on, or after ⌘ was let go, never shows", async ({ page }) => {
  await open(page, "Start here.\n\nsee [[Slow]] and [[Gone]]\n");
  let point = await pointAt(page, "Slow");
  await page.mouse.move(point.x, point.y);
  await page.keyboard.down("Meta");
  point = await pointAt(page, "Gone");
  await page.mouse.move(point.x, point.y);
  await expect(popover(page)).toContainText("No note is named Gone.");
  await page.waitForTimeout(600);
  await expect(popover(page)).toContainText("No note is named Gone.");
  await page.keyboard.up("Meta");
  await expect(popover(page)).toHaveCount(0);
  point = await pointAt(page, "Slow");
  await page.mouse.move(point.x, point.y);
  await page.keyboard.down("Meta");
  await page.keyboard.up("Meta");
  await page.waitForTimeout(600);
  await expect(popover(page)).toHaveCount(0);
  expect((await asked(page)).map((message) => (message as { target: string }).target)).toEqual(["Slow", "Gone", "Slow"]);
});

test("without ⌘ the editor shows nothing, and Esc closes an open preview", async ({ page }) => {
  await open(page, "Start here.\n\nsee [[Plan]] now\n");
  const { x, y } = await pointAt(page, "Plan");
  await page.mouse.move(x, y);
  await page.waitForTimeout(600);
  await expect(popover(page)).toHaveCount(0);
  expect(await asked(page)).toEqual([]);
  await page.keyboard.down("Meta");
  await expect(popover(page)).toContainText("Intro words.");
  await page.keyboard.press("Escape");
  await expect(popover(page)).toHaveCount(0);
  await page.keyboard.up("Meta");
});

test("a Markdown link to a note shows it, and a link to no note says why", async ({ page }) => {
  await open(page, "Start here.\n\n[the plan](Plan.md#light) and [[Gone]]\n");
  let point = await pointAt(page, "the plan");
  await page.mouse.move(point.x, point.y);
  await page.keyboard.down("Meta");
  await expect(popover(page)).toContainText("Bright words.");
  point = await pointAt(page, "Gone");
  await page.mouse.move(point.x, point.y);
  await expect(popover(page)).toContainText("No note is named Gone.");
  await page.keyboard.up("Meta");
  expect(await asked(page)).toEqual([
    { type: "peekLink", wikilink: false, target: "Plan.md#light" },
    { type: "peekLink", wikilink: true, target: "Gone" },
  ]);
});

test("in the preview, resting on a link shows its note, the pointer can move into it, and moving away closes it", async ({ page }) => {
  await open(page, "Start here.\n\nsee [[Plan]] now\n");
  await receive(page, { type: "setMode", mode: "preview" });
  const link = page.locator(".preview a.wikilink");
  await link.hover();
  await expect(popover(page)).toContainText("Intro words.");
  const box = await popover(page).boundingBox();
  if (!box) throw new Error("the popover has no box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
  await page.waitForTimeout(400);
  await expect(popover(page)).toContainText("Intro words.");
  await page.mouse.move(2, 2);
  await expect(popover(page)).toHaveCount(0);
  await link.hover();
  await expect(popover(page)).toContainText("Intro words.");
  await page.mouse.down();
  await expect(popover(page)).toHaveCount(0);
  await page.mouse.up();
  expect((await sent(page)).filter((m) => (m as { type: string }).type === "openWikiLink")).toEqual([{ type: "openWikiLink", target: "Plan", create: true }]);
});

test("the popover sits on a neutral raised surface with one hairline, never an accent", async ({ page }) => {
  await open(page, "Start here.\n\nsee [[Plan]] now\n");
  const { x, y } = await pointAt(page, "Plan");
  await page.mouse.move(x, y);
  await page.keyboard.down("Meta");
  await expect(popover(page)).toBeVisible();
  const look = await popover(page).evaluate((element) => {
    const css = getComputedStyle(element);
    return { border: css.borderTopColor, width: css.borderTopWidth, maxWidth: css.maxWidth, maxHeight: css.maxHeight, overflow: css.overflowY };
  });
  const [r, g, b] = look.border.match(/[\d.]+/g)?.map(Number) ?? [];
  expect([r, g]).toEqual([b, b]);
  expect(look).toMatchObject({ width: "1px", maxWidth: "320px", maxHeight: "240px", overflow: "auto" });
  await page.keyboard.up("Meta");
});
