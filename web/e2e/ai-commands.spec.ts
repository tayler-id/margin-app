import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "AI": with Off nothing shows, and each way in reaches the same run.
const text = "# One\n\nFirst section here\n\n# Two\n\nSecond section\n";

async function open(page: Page, enabled: boolean): Promise<void> {
  await page.setViewportSize({ width: 640, height: 500 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text, profile: "all" });
  if (enabled) await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const palette = (page: Page) => page.getByRole("dialog", { name: "Commands" });
const runs = (page: Page) => page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent.filter(({ type }) => type === "aiRun"));

async function selectWord(page: Page, word: string): Promise<void> {
  const box = await page.evaluate((target) => {
    const walker = document.createTreeWalker(document.querySelector(".cm-content") as Node, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(target) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + target.length);
      const { left, right, top, bottom } = range.getBoundingClientRect();
      return { left, right, y: (top + bottom) / 2 };
    }
    throw new Error(`no ${target}`);
  }, word);
  await page.mouse.move(box.left + 0.5, box.y);
  await page.mouse.down();
  await page.mouse.move(box.right - 0.5, box.y, { steps: 5 });
  await page.mouse.up();
}

test("with AI off, no way in shows and ⌘J does nothing", async ({ page }) => {
  await open(page, false);
  await receive(page, { type: "showPalette" });
  await expect(palette(page).locator(".palette-row", { hasText: "Rewrite" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Meta+j");
  await expect(palette(page)).toHaveCount(0);
  await selectWord(page, "section");
  await expect(page.getByRole("toolbar", { name: "Format" })).toBeVisible();
  await expect(page.getByRole("button", { name: "AI" })).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  await expect(page.locator(".cm-tooltip-autocomplete")).toBeVisible();
  await expect(page.locator(".cm-tooltip-autocomplete li", { hasText: "Bullet list" })).toHaveCount(1);
  await expect(page.locator(".cm-tooltip-autocomplete li", { hasText: "AI…" })).toHaveCount(0);
});

test("the palette runs a command on the selection", async ({ page }) => {
  await open(page, true);
  await selectWord(page, "section");
  await receive(page, { type: "showPalette" });
  await page.keyboard.type("shorten");
  await page.keyboard.press("Enter");
  expect(await runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.shorten", scope: "selection", text: "section" }]);
});

test("⌘J lists only the AI commands, and running one reads the caret's section", async ({ page }) => {
  await open(page, true);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Meta+j");
  await expect(palette(page).getByRole("option")).toHaveText(["Rewrite", "Shorten", "Expand", "Fix Grammar", "Change Tone…", "Change Reading Level…", "Translate…", "Write Outline", "Summarize", "Notes to Draft", "Draft from Template…", "Suggest Headings", "Suggest Title", "Prose to Table", "Prose to Checklist", "Pull Action Items", "Meeting Notes from Transcript", "Prose to Diagram", "Explain", "Write Tests for Block", "Review Draft", "Check Against…", "Ask About Notes…", "Ask in Chat", "Describe Image", "Notes Needing Review", "Review Agent Proposals", "Change Across Notes…", "Undo Change Across Notes"]);
  await page.keyboard.press("Enter");
  expect(await runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.rewrite", scope: "section", text: "# One\n\nFirst section here" }]);
});

test("the popover's AI button opens the same list", async ({ page }) => {
  await open(page, true);
  await selectWord(page, "section");
  await page.getByRole("button", { name: "AI" }).click();
  await expect(palette(page).getByRole("option").first()).toHaveText("Rewrite");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  expect(await runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.shorten", scope: "selection", text: "section" }]);
});

test("the slash menu's AI row opens the same list and leaves no slash behind", async ({ page }) => {
  await open(page, true);
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.type("/ai");
  await page.locator(".cm-tooltip-autocomplete li", { hasText: "AI…" }).click();
  await expect(palette(page).getByRole("option").first()).toHaveText("Rewrite");
  await expect(page.locator(".cm-content")).not.toContainText("/ai");
});

test("a command that needs a detail asks, and sends what was typed", async ({ page }) => {
  await open(page, true);
  await selectWord(page, "section");
  await page.keyboard.press("Meta+j");
  await palette(page).locator(".palette-row", { hasText: "Translate…" }).click();
  await expect(page.getByRole("textbox", { name: "Into which language?" })).toBeFocused();
  await page.keyboard.type("French");
  await page.keyboard.press("Enter");
  expect(await runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.translate", scope: "selection", text: "section", detail: "French" }]);
});

test("Esc on the question runs nothing", async ({ page }) => {
  await open(page, true);
  await page.keyboard.press("Meta+j");
  await palette(page).locator(".palette-row", { hasText: "Translate…" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Into which language?" })).toHaveCount(0);
  expect(await runs(page)).toEqual([]);
});

test("turning AI off takes the commands and ⌘J away again", async ({ page }) => {
  await open(page, true);
  await receive(page, { type: "setAI", enabled: false });
  await page.keyboard.press("Meta+j");
  await expect(palette(page)).toHaveCount(0);
});

test("each run has its own number", async ({ page }) => {
  await open(page, true);
  for (const title of ["Rewrite", "Expand"]) {
    await page.keyboard.press("Meta+j");
    await palette(page).locator(".palette-row", { hasText: title }).click();
  }
  expect((await runs(page)).map((run) => (run as unknown as { run: number }).run)).toEqual([1, 2]);
});
