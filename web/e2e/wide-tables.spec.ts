import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.41: a table wider than the editor or the preview.

const paragraph = "This paragraph runs on long enough to wrap at any width the panel takes, so it shows that the editor still wraps prose while a table row stays on one line.";
const row = "| Harbour Freight Ltd | North Atlantic | ops@harbour.example | Net 30, with a 2% discount for payment inside ten days | 2027-03-01 | Prefers email over calls, and sends the quarterly report late |";
const text = [
  "# Vendors",
  "",
  paragraph,
  "",
  "| Vendor | Region | Contact | Contract terms | Renewal | Notes |",
  "| --- | --- | --- | --- | --- | --- |",
  row,
  "| Kestrel Logistics | Baltic | desk@kestrel.example | Net 45 | 2026-12-15 | New this year |",
  "",
  "After the table.",
  "",
  "| Size | Count |",
  "| --- | --- |",
  "| Small | 4 |",
  "",
].join("\n");
const settings = { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: false };

async function open(page: Page, at = 0): Promise<void> {
  await page.setViewportSize({ width: 640, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings });
  await receive(page, { type: "openDocument", id: "Vendors.md", epoch: 1, text, profile: "all", selection: { anchor: at, head: at } });
}

const line = (page: Page, holding: string) => page.locator(".cm-line", { hasText: holding }).first();
const height = async (page: Page, holding: string) => (await line(page, holding).boundingBox())?.height ?? 0;
const scrollLeft = (page: Page) => page.locator(".cm-scroller").evaluate((scroller) => scroller.scrollLeft);

test("a table row stays on one line in the editor while a paragraph still wraps", async ({ page }) => {
  await open(page);
  const one = await height(page, "After the table.");
  expect(one).toBeGreaterThan(0);
  expect(await height(page, "Harbour Freight Ltd")).toBeCloseTo(one, 0);
  expect(await height(page, "| Vendor | Region")).toBeCloseTo(one, 0);
  expect(await height(page, "This paragraph runs on")).toBeGreaterThan(one * 1.5);
  const scroller = await page.locator(".cm-scroller").evaluate((element) => ({ wide: element.scrollWidth, shown: element.clientWidth }));
  expect(scroller.wide).toBeGreaterThan(scroller.shown);
});

test("the editor follows the caret along a long row, and comes back when the caret leaves the table", async ({ page }) => {
  await open(page, text.indexOf(row) + row.length);
  await page.locator(".cm-content").focus();
  await expect.poll(() => scrollLeft(page)).toBeGreaterThan(100);
  const scrolled = await scrollLeft(page);
  const shown = await page.locator(".cm-scroller").boundingBox();
  const harbour = await line(page, "Harbour Freight Ltd").boundingBox();
  if (!shown || !harbour) throw new Error("no editor or row to click");
  await page.mouse.click(shown.x + shown.width - 60, harbour.y + harbour.height / 2);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(await scrollLeft(page), "a click along the row keeps the editor where it is").toBe(scrolled);
  await page.keyboard.press("Meta+ArrowDown");
  await expect.poll(() => scrollLeft(page)).toBe(0);
});

async function preview(page: Page): Promise<void> {
  await open(page);
  await receive(page, { type: "setMode", mode: "preview" });
  await expect(page.locator(".panes > .preview table").first()).toBeVisible();
}

const cell = (page: Page, holding: string) => page.locator(".panes > .preview td", { hasText: holding }).first();
/** How many lines a cell's text takes, from the tops of its text's boxes. A cell's own box is as tall as its row. */
const textLines = (page: Page, holding: string) =>
  cell(page, holding).evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
  });

test("the preview's wide table scrolls sideways in its own box, with short cells on one line and long ones at least 16em", async ({ page }) => {
  await preview(page);
  const table = page.locator(".panes > .preview table").first();
  const box = await table.evaluate((element) => ({ wide: element.scrollWidth, shown: element.clientWidth, overflow: getComputedStyle(element).overflowX }));
  expect(box.overflow).toBe("auto");
  expect(box.wide).toBeGreaterThan(box.shown);
  expect(await textLines(page, "2027-03-01")).toBe(1);
  expect(await textLines(page, "Harbour Freight Ltd")).toBe(1);
  expect(await textLines(page, "Prefers email")).toBeGreaterThan(1);
  const em = await cell(page, "Net 30").evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
  expect((await cell(page, "Net 30").boundingBox())?.width).toBeGreaterThanOrEqual(16 * em);
});

test("a narrow table in the preview stays as narrow as its cells", async ({ page }) => {
  await preview(page);
  const small = page.locator(".panes > .preview table").nth(1);
  const widths = await small.evaluate((element) => ({ table: element.getBoundingClientRect().width, preview: (element.closest(".preview") as HTMLElement).clientWidth }));
  expect(widths.table).toBeLessThan(widths.preview / 2);
  expect(await small.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test("Export…, Print and Copy as HTML lay the table out in the page as before", async ({ page }) => {
  await open(page);
  const { html } = (await receive(page, { type: "renderHTML" })) as { html: string };
  expect(html).not.toContain('class="long"');
  await page.setContent(html);
  const exported = await page.locator("table").first().evaluate((element) => ({ display: getComputedStyle(element).display, wide: element.scrollWidth, shown: element.clientWidth }));
  expect(exported.display).toBe("table");
  expect(exported.wide).toBeLessThanOrEqual(exported.shown + 1);
});

test("a printed preview keeps the table in the page", async ({ page }) => {
  await preview(page);
  await page.emulateMedia({ media: "print" });
  expect(await page.locator(".panes > .preview table").first().evaluate((element) => getComputedStyle(element).display)).toBe("table");
});
