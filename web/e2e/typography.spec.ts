import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "Editor typography" (U13). No setSettings here, so the page's own defaults show.
const text = "# One\n\n## Two\n\n### Three\n\n#### Four\n\n##### Five\n\n###### Six\n\nBody line\n\nSetext\n===\n";

async function open(page: Page, width = 900): Promise<void> {
  await page.setViewportSize({ width, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all" });
}

const line = (page: Page, words: string) => page.locator(".cm-line", { hasText: words }).first();

async function lineStyle(page: Page, words: string) {
  return line(page, words).evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      size: Number.parseFloat(style.fontSize),
      weight: style.fontWeight,
      tracking: style.letterSpacing === "normal" ? 0 : Number.parseFloat(style.letterSpacing),
      lineHeight: Number.parseFloat(style.lineHeight),
      above: Number.parseFloat(style.paddingTop),
    };
  });
}

test("body text is 15 px on a 24 px line pitch", async ({ page }) => {
  await open(page);
  const body = await lineStyle(page, "Body line");
  expect([body.size, body.lineHeight]).toEqual([15, 24]);
  expect(await page.locator(".cm-content").evaluate((node) => getComputedStyle(node).fontSize)).toBe("15px");
});

for (const [words, size, weight, tracking, lineHeight, above] of [
  ["One", 26.25, "700", -0.2625, 32.8125, 21],
  ["Two", 21, "700", -0.21, 26.25, 12.6],
  ["Three", 17.25, "650", 0, 21.5625, 6.9],
  ["Four", 15, "650", 0, 18.75, 6],
  ["Five", 15, "650", 0, 18.75, 6],
  ["Six", 15, "650", 0, 18.75, 6],
  ["Setext", 26.25, "700", -0.2625, 32.8125, 21],
] as const) {
  test(`the heading line "${words}" is ${size} px at weight ${weight} with ${above} px above it`, async ({ page }) => {
    await open(page);
    const read = await lineStyle(page, words);
    expect(read.size).toBeCloseTo(size, 2);
    expect(read.weight).toBe(weight);
    expect(read.tracking).toBeCloseTo(tracking, 2);
    expect(read.lineHeight).toBeCloseTo(lineHeight, 2);
    expect(read.above).toBeCloseTo(above, 2);
  });
}

test("the text column is centered, with at least 32 px each side at any width", async ({ page }) => {
  await open(page);
  await receive(page, { type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 15, maxLineWidth: 72, lineNumbers: false, spellCheck: true, remoteImages: true, hideSyntax: false } });
  const sides = () =>
    page.locator(".cm-content").evaluate((node) => {
      const content = node.getBoundingClientRect();
      const scroller = node.closest(".cm-scroller")?.getBoundingClientRect();
      if (!scroller) throw new Error("no scroller");
      const style = getComputedStyle(node);
      const left = content.left - scroller.left + Number.parseFloat(style.paddingLeft);
      const right = scroller.right - content.right + Number.parseFloat(style.paddingRight);
      return { left, right };
    });
  const wide = await sides();
  expect(wide.left).toBeGreaterThan(32);
  expect(Math.abs(wide.left - wide.right)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 320, height: 600 });
  const narrow = await sides();
  expect([narrow.left, narrow.right]).toEqual([32, 32]);
});

test("the text starts 28 px down, and the last line scrolls up to leave 40% of the editor below it", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await openEditorPage(page);
  const long = Array.from({ length: 200 }, (_, index) => `Line ${index}`).join("\n");
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: long, profile: "all" });
  const top = await page.locator(".cm-line").first().evaluate((node) => {
    const scroller = node.closest(".cm-scroller")?.getBoundingClientRect();
    if (!scroller) throw new Error("no scroller");
    return node.getBoundingClientRect().top - scroller.top;
  });
  expect(top).toBe(28);
  await page.locator(".cm-scroller").evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect(page.locator(".cm-line", { hasText: "Line 199" })).toBeVisible();
  const read = await page.locator(".cm-line", { hasText: "Line 199" }).evaluate((node) => {
    const editor = node.closest(".cm-editor")?.getBoundingClientRect();
    if (!editor) throw new Error("no editor");
    return { below: editor.bottom - node.getBoundingClientRect().bottom, height: editor.height };
  });
  expect(read.below).toBeCloseTo(read.height * 0.4, 0);
});

test("the caret is 2 px wide in the label color, and the counts bar 28 px tall", async ({ page }) => {
  await open(page);
  await page.locator(".cm-content").click();
  const caret = await page.locator(".cm-cursor").first().evaluate((node) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--label)";
    document.body.append(probe);
    const label = getComputedStyle(probe).color;
    probe.remove();
    const style = getComputedStyle(node);
    return { width: style.borderLeftWidth, color: style.borderLeftColor, label };
  });
  expect(caret.width).toBe("2px");
  expect(caret.color).toBe(caret.label);
  expect(await page.locator(".counts").evaluate((node) => node.getBoundingClientRect().height)).toBe(28);
});
