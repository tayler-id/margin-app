import { expect, test, type Locator, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.351: Settings' Text direction, and a note's dir property in its place.

const body = "# שלום עולם\n\nThe harbour plan.\n\nמספר 40 על המזח.\n";
const settings = { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: false };

async function open(page: Page, direction: "auto" | "ltr" | "rtl", text = body): Promise<void> {
  await page.setViewportSize({ width: 760, height: 700 });
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: { ...settings, textDirection: direction } });
  await receive(page, { type: "openDocument", id: "Notes/Harbour.md", epoch: 4, text, profile: "all" });
}

const direction = (locator: Locator) => locator.evaluate((element) => getComputedStyle(element).direction);
const line = (page: Page, words: string) => page.locator(".cm-line", { hasText: words });

test("Right to left runs every editor line right to left, a Latin one too", async ({ page }) => {
  await open(page, "rtl");
  await expect(line(page, "The harbour plan.")).toHaveAttribute("dir", "rtl");
  expect(await direction(line(page, "The harbour plan."))).toBe("rtl");
  expect(await direction(line(page, "שלום עולם"))).toBe("rtl");
});

test("Left to right runs a Hebrew line left to right", async ({ page }) => {
  await open(page, "ltr");
  await expect(line(page, "מספר 40")).toHaveAttribute("dir", "ltr");
  expect(await direction(line(page, "מספר 40"))).toBe("ltr");
});

test("Right to left sets the preview's direction, and no block takes its own", async ({ page }) => {
  await open(page, "rtl");
  await receive(page, { type: "setMode", mode: "preview" });
  const preview = page.locator(".panes > .preview");
  await expect(preview).toHaveAttribute("dir", "rtl");
  const latin = preview.locator("p", { hasText: "The harbour plan." });
  await expect(latin).toBeVisible();
  expect(await direction(latin)).toBe("rtl");
  await expect(preview.locator("[dir]"), "no block of the preview carries a direction of its own").toHaveCount(0);
});

test("Left to right holds the preview's Hebrew blocks left to right", async ({ page }) => {
  await open(page, "ltr");
  await receive(page, { type: "setMode", mode: "preview" });
  const preview = page.locator(".panes > .preview");
  await expect(preview).toHaveAttribute("dir", "ltr");
  const hebrew = preview.locator("p", { hasText: "מספר 40" });
  await expect(hebrew).toBeVisible();
  expect(await direction(hebrew)).toBe("ltr");
  await expect(preview.locator("[dir]")).toHaveCount(0);
});

test("Right to left sets the export's direction", async ({ page }) => {
  await open(page, "rtl");
  const { html } = (await receive(page, { type: "renderHTML" })) as { html: string };
  expect(html).toContain('<article class="preview" dir="rtl">');
  expect(html.match(/ dir="/g), "the article's direction and no block's").toHaveLength(1);
});

test("Automatic leaves the preview and the export without a direction of their own", async ({ page }) => {
  await open(page, "auto");
  await receive(page, { type: "setMode", mode: "preview" });
  await expect(page.locator(".panes > .preview p", { hasText: "The harbour plan." })).toBeVisible();
  await expect(page.locator(".panes > .preview")).not.toHaveAttribute("dir", /./);
  const { html } = (await receive(page, { type: "renderHTML" })) as { html: string };
  expect(html).toContain('<article class="preview">');
});

test("a note's dir property takes the setting's place, and an edit to it takes effect", async ({ page }) => {
  await open(page, "rtl", `---\ndir: ltr\n---\n${body}`);
  await expect(line(page, "מספר 40")).toHaveAttribute("dir", "ltr");
  await page.locator(".cm-content").focus();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowUp" : "Control+Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("auto");
  await expect(line(page, "מספר 40")).toHaveAttribute("dir", "auto");
  await expect(line(page, "The harbour plan.")).toHaveAttribute("dir", "auto");
  expect(await direction(line(page, "The harbour plan."))).toBe("ltr");
});

test("changing the setting turns an open note at once, in the editor and the preview", async ({ page }) => {
  await open(page, "auto");
  await receive(page, { type: "setMode", mode: "split" });
  await expect(line(page, "The harbour plan.")).toHaveAttribute("dir", "auto");
  await receive(page, { type: "setSettings", settings: { ...settings, textDirection: "rtl" } });
  await expect(line(page, "The harbour plan.")).toHaveAttribute("dir", "rtl");
  await expect(page.locator(".panes > .preview")).toHaveAttribute("dir", "rtl");
  await expect(page.locator(".panes > .preview p", { hasText: "The harbour plan." })).toBeVisible();
});
