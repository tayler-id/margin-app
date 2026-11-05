import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

const defaults = { profile: "all", fontFamily: "system", fontSize: 14, maxLineWidth: 72, lineNumbers: false, spellCheck: true, remoteImages: true, hideSyntax: false };

async function open(page: Page, text: string, settings: Partial<typeof defaults> = {}): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: { ...defaults, ...settings } });
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: settings.profile ?? "all" });
}

const content = (page: Page) => page.locator(".cm-content");
const style = (page: Page, property: "fontFamily") => content(page).evaluate((node, name) => getComputedStyle(node)[name], property);
/** The width the text wraps at: the content box less its padding. */
const column = (page: Page) =>
  content(page).evaluate((node) => {
    const computed = getComputedStyle(node);
    return node.getBoundingClientRect().width - Number.parseFloat(computed.paddingLeft) - Number.parseFloat(computed.paddingRight);
  });

test("the font family setting sets the editor's typeface, and the preview keeps its own", async ({ page }) => {
  await open(page, "Words\n");
  const system = await style(page, "fontFamily");
  await receive(page, { type: "setSettings", settings: { ...defaults, fontFamily: "monospaced" } });
  expect(await style(page, "fontFamily")).toMatch(/^ui-monospace/);
  await receive(page, { type: "setSettings", settings: { ...defaults, fontFamily: "serif" } });
  expect(await style(page, "fontFamily")).toMatch(/^ui-serif/);
  await receive(page, { type: "setSettings", settings: { ...defaults, fontFamily: "system" } });
  expect(await style(page, "fontFamily")).toBe(system);
  const previewFont = await page.locator("article.preview").evaluate((node) => getComputedStyle(node).fontFamily);
  await receive(page, { type: "setSettings", settings: { ...defaults, fontFamily: "monospaced" } });
  expect(await page.locator("article.preview").evaluate((node) => getComputedStyle(node).fontFamily)).toBe(previewFont);
});

test("the line width setting caps the editor's text at that many characters, and off lets it fill the editor", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 600 });
  await open(page, "Words\n", { maxLineWidth: 40 });
  const forty = await column(page);
  const ch = await page.locator(".cm-editor").evaluate((editor) => {
    const probe = document.createElement("span");
    probe.style.position = "absolute";
    probe.textContent = "0".repeat(40);
    editor.append(probe);
    const width = probe.getBoundingClientRect().width;
    probe.remove();
    return width;
  });
  expect(Math.abs(forty - ch)).toBeLessThan(2);
  // Native leaves the key out when the limit is off.
  const { maxLineWidth: _width, ...off } = defaults;
  await receive(page, { type: "setSettings", settings: off });
  expect(await column(page)).toBeGreaterThan(1000);
});

test("line numbers show in a gutter only when the setting is on", async ({ page }) => {
  await open(page, "one\ntwo\n");
  await expect(page.locator(".cm-lineNumbers")).toHaveCount(0);
  await receive(page, { type: "setSettings", settings: { ...defaults, lineNumbers: true } });
  await expect(page.locator(".cm-lineNumbers .cm-gutterElement").filter({ hasText: /^2$/ })).toHaveCount(1);
  await receive(page, { type: "setSettings", settings: { ...defaults, lineNumbers: false } });
  await expect(page.locator(".cm-lineNumbers")).toHaveCount(0);
});

test("the line number gutter sits on the editor's own surface in dim label text, with no fill or border of its own", async ({ page }) => {
  await open(page, "one\ntwo\n", { lineNumbers: true });
  const gutter = await page.locator(".cm-gutters").evaluate((node) => {
    const computed = getComputedStyle(node);
    return { fill: computed.backgroundColor, border: computed.borderRightStyle };
  });
  expect(gutter).toEqual({ fill: "rgba(0, 0, 0, 0)", border: "none" });
  const number = await page.locator(".cm-lineNumbers .cm-gutterElement").filter({ hasText: /^1$/ }).evaluate((node) => getComputedStyle(node).color);
  const dimmed = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--secondary-label)";
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  expect(number).toBe(dimmed);
});

test("spell check follows the setting", async ({ page }) => {
  await open(page, "Wrods\n");
  await expect(content(page)).toHaveAttribute("spellcheck", "true");
  await receive(page, { type: "setSettings", settings: { ...defaults, spellCheck: false } });
  await expect(content(page)).toHaveAttribute("spellcheck", "false");
});

test("the default flavor renders a note with no front matter, and a note's own flavor still wins", async ({ page }) => {
  await open(page, "==marked==\n");
  await receive(page, { type: "setMode", mode: "split" });
  await expect(page.locator("article.preview mark")).toHaveText("marked");
  await receive(page, { type: "setSettings", settings: { ...defaults, profile: "commonmark" } });
  await expect(page.locator("article.preview mark")).toHaveCount(0);
  await expect(page.locator("article.preview p")).toHaveText("==marked==");
  await receive(page, { type: "openDocument", id: "Own.md", epoch: 2, text: "---\nflavor: all\n---\n==marked==\n", profile: "commonmark" });
  await expect(page.locator("article.preview mark")).toHaveText("marked");
});

test("a note opened again from the cache takes the settings changed while it was away", async ({ page }) => {
  await open(page, "first\n");
  await receive(page, { type: "openDocument", id: "Other.md", epoch: 2, text: "other\n", profile: "all" });
  await receive(page, { type: "setSettings", settings: { ...defaults, lineNumbers: true, spellCheck: false } });
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 3, text: "first\n", profile: "all" });
  await expect(page.locator(".cm-lineNumbers")).toHaveCount(1);
  await expect(content(page)).toHaveAttribute("spellcheck", "false");
});
