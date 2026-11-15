import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.37: Settings' Theme. Sepia paints a warm surface behind the editor and the preview and sets
// Margin's color tokens, Standard paints nothing, and the export stays black on white.

const text = "# Harbour\n\nThe plan has three parts.\n\n---\n\n## Sizes\n\nForty.\n";
const settings = { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: false };

async function open(page: Page, theme: "standard" | "sepia", scheme: "light" | "dark" = "light"): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme });
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: { ...settings, theme } });
  await receive(page, { type: "openDocument", id: "Harbour.md", epoch: 1, text, profile: "all" });
}

const style = (page: Page, selector: string, property: string) => page.locator(selector).first().evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);

test("Sepia paints its warm surface behind the editor and sets its text, in light", async ({ page }) => {
  await open(page, "sepia");
  expect(await style(page, "body", "background-color")).toBe("rgb(246, 240, 228)");
  expect(await style(page, ".cm-line", "color")).toBe("rgba(58, 45, 30, 0.92)");
});

test("Sepia has its own dark surface and text", async ({ page }) => {
  await open(page, "sepia", "dark");
  expect(await style(page, "body", "background-color")).toBe("rgb(36, 32, 27)");
  expect(await style(page, ".cm-line", "color")).toBe("rgba(240, 228, 208, 0.9)");
});

test("Sepia reaches a slide and the preview", async ({ page }) => {
  await open(page, "sepia");
  await page.locator(".cm-content").focus();
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Start Presentation");
  await page.keyboard.press("Enter");
  await expect(page.locator(".slide h1")).toBeVisible();
  expect(await style(page, ".slides", "background-color")).toBe("rgb(250, 245, 236)");
  await page.keyboard.press("Escape");
  await receive(page, { type: "setMode", mode: "preview" });
  await expect(page.locator(".panes > .preview p").first()).toBeVisible();
  expect(await style(page, ".panes > .preview p", "color")).toBe("rgba(58, 45, 30, 0.92)");
});

test("Standard paints no surface, and a change back from Sepia takes Sepia away", async ({ page }) => {
  await open(page, "standard");
  expect(await style(page, "body", "background-color")).toBe("rgba(0, 0, 0, 0)");
  await receive(page, { type: "setSettings", settings: { ...settings, theme: "sepia" } });
  expect(await style(page, "body", "background-color")).toBe("rgb(246, 240, 228)");
  await receive(page, { type: "setSettings", settings: { ...settings, theme: "standard" } });
  expect(await style(page, "body", "background-color")).toBe("rgba(0, 0, 0, 0)");
});

// M24.371: a folder's own theme, as native sends its CSS.
test("a folder's own theme takes the built-in one's place, holds through a settings change, and an empty one gives it back", async ({ page }) => {
  await open(page, "sepia");
  await receive(page, { type: "ownTheme", css: ":root { --surface: rgb(1, 2, 3); }" });
  expect(await style(page, "body", "background-color")).toBe("rgb(1, 2, 3)");
  expect(await style(page, ".cm-line", "color"), "the built-in one's tokens are gone, so the rest are Standard's").not.toBe("rgba(58, 45, 30, 0.92)");
  await receive(page, { type: "setSettings", settings: { ...settings, theme: "sepia" } });
  expect(await style(page, "body", "background-color")).toBe("rgb(1, 2, 3)");
  await receive(page, { type: "ownTheme", css: "" });
  expect(await style(page, "body", "background-color")).toBe("rgb(246, 240, 228)");
});

test("a folder theme's @import and font reach no network, as the page's policy refuses them", async ({ page }) => {
  await open(page, "standard");
  const asked: string[] = [];
  await page.route("https://example.com/**", async (route) => {
    asked.push(route.request().url());
    await route.fulfill({ status: 200, contentType: "text/css", body: "" });
  });
  await page.evaluate(() => {
    const refused: string[] = [];
    (window as unknown as { refused: string[] }).refused = refused;
    document.addEventListener("securitypolicyviolation", (event) => refused.push(event.blockedURI));
  });
  const css = `@import url("https://example.com/far.css");
@font-face { font-family: Far; src: url("https://example.com/far.woff2"); }
.cm-content { font-family: Far; }`;
  await receive(page, { type: "ownTheme", css });
  await expect.poll(() => page.evaluate(() => [...(window as unknown as { refused: string[] }).refused].sort())).toEqual(["https://example.com/far.css", "https://example.com/far.woff2"]);
  expect(asked).toEqual([]);
});

test("Export…, Print and Copy as HTML stay as they are under Sepia", async ({ page }) => {
  await open(page, "standard");
  const plain = ((await receive(page, { type: "renderHTML" })) as { html: string }).html;
  await receive(page, { type: "setSettings", settings: { ...settings, theme: "sepia" } });
  const themed = ((await receive(page, { type: "renderHTML" })) as { html: string }).html;
  expect(themed).toBe(plain);
});
