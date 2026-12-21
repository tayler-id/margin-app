import { expect, test, type Locator, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.35: each line and block runs in the direction of its own first strong letter.

const note = "# שלום עולם\n\nThe harbour plan.\n\nמספר 40 על המזח.\n\n- פריט ראשון\n- פריט שני\n- Third item\n\n> ציטוט\n\n| עמודה | Column |\n| --- | --- |\n| א | b |\n";

async function open(page: Page, caret = 0): Promise<void> {
  await page.setViewportSize({ width: 760, height: 900 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Notes/Harbour.md", epoch: 4, text: note, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

const direction = (locator: Locator) => locator.evaluate((element) => getComputedStyle(element).direction);
const lines = (page: Page) => page.locator(".cm-line");

test("each editor line runs in the direction of its first strong letter", async ({ page }) => {
  await open(page);
  await expect(lines(page).nth(0)).toHaveAttribute("dir", "auto");
  expect(await direction(lines(page).nth(0)), "# שלום עולם").toBe("rtl");
  expect(await direction(lines(page).nth(2)), "The harbour plan.").toBe("ltr");
  expect(await direction(lines(page).nth(4)), "a line that starts with a Hebrew word and holds a number").toBe("rtl");
  const [mark, heading] = await Promise.all([lines(page).nth(0).locator(".cm-heading-mark").boundingBox(), lines(page).nth(0).boundingBox()]);
  expect(mark?.x ?? 0, "a right-to-left heading's mark hangs past the line's right edge").toBeGreaterThanOrEqual((heading?.x ?? 0) + (heading?.width ?? 0) - 3);
});

// The line's end sits at its left in right-to-left text, so the right arrow steps back over the
// period. Read left to right, the same end sits at the right, and the arrow leaves the line.
test("the arrow keys move through a right-to-left line by where its letters sit", async ({ page }) => {
  const end = note.indexOf("המזח.") + "המזח.".length;
  await open(page, end);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("X");
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  expect(flushed?.text).toBe(note.replace("המזח.", "המזחX."));
});

test("a right-to-left quote line draws its rule on the right", async ({ page }) => {
  await open(page);
  await receive(page, { type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: true } });
  const quote = lines(page).nth(10);
  await expect(quote).toHaveClass(/cm-quote-line/);
  expect(await quote.evaluate((element) => getComputedStyle(element).boxShadow)).toContain("-2px 0px 0px");
  expect(await quote.evaluate((element) => getComputedStyle(element).paddingRight), "the room beside the rule").toBe("14px");
});

test("the preview gives each block its own direction, with markers, the quote's rule and headers on its start side", async ({ page }) => {
  await open(page);
  await receive(page, { type: "setMode", mode: "preview" });
  const preview = page.locator(".panes > .preview");
  await expect(preview.locator("h1")).toHaveAttribute("dir", "rtl");
  expect(await direction(preview.locator("h1"))).toBe("rtl");
  expect(await direction(preview.locator("p", { hasText: "The harbour plan." }))).toBe("ltr");
  expect(await direction(preview.locator("p", { hasText: "מספר" }))).toBe("rtl");
  const list = preview.locator("ul");
  expect(await direction(list)).toBe("rtl");
  expect(await direction(list.locator("li").first())).toBe("rtl");
  expect(await direction(list.locator("li").nth(2)), "an English item keeps its list's side").toBe("rtl");
  const [right, left] = await list.evaluate((element) => [parseFloat(getComputedStyle(element).paddingRight), parseFloat(getComputedStyle(element).paddingLeft)]);
  expect(right, "the markers' room on the right").toBeGreaterThan(0);
  expect(left).toBe(0);
  expect(await preview.locator("blockquote").evaluate((element) => [getComputedStyle(element).borderRightWidth, getComputedStyle(element).borderLeftWidth])).toEqual(["1px", "0px"]);
  const [table, heading] = await Promise.all([preview.locator("table").boundingBox(), preview.locator("h1").boundingBox()]);
  expect(Math.abs((table?.x ?? 0) + (table?.width ?? 0) - ((heading?.x ?? 0) + (heading?.width ?? 0))), "a right-to-left table sits on the right").toBeLessThan(2);
  const header = preview.locator("th").first();
  expect(await direction(header)).toBe("rtl");
  expect(await header.evaluate((element) => getComputedStyle(element).textAlign)).toBe("start");
});

test("Export…, Print and Copy as HTML carry each block's direction", async ({ page }) => {
  await open(page);
  const { html } = (await receive(page, { type: "renderHTML" })) as { html: string };
  expect(html).toMatch(/<h1[^>]* dir="rtl"/);
  expect(html, "an English paragraph in a left-to-right page carries nothing").toContain("<p>The harbour plan.</p>");
  expect(html).toMatch(/<ul[^>]* dir="rtl"/);
  expect(html).not.toMatch(/<li[^>]* dir=/);
  expect(html).toMatch(/<blockquote[^>]* dir="rtl"/);
  expect(html).toMatch(/<table[^>]* dir="rtl"/);
  expect(html).not.toMatch(/<t[dh][^>]* dir=/);
});

test("a slide gives its blocks their direction too", async ({ page }) => {
  await open(page);
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Start Presentation");
  await page.keyboard.press("Enter");
  const slide = page.getByRole("dialog", { name: "Presentation" }).locator(".slide");
  await expect(slide.locator("h1")).toHaveAttribute("dir", "rtl");
  expect(await direction(slide.locator("p", { hasText: "The harbour plan." }))).toBe("ltr");
});
