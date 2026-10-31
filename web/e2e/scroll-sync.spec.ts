import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// Every line names its own number, so a test reads which source line sits at the top of each pane.
// Blocks alternate: a heading, then a three-line paragraph, then a blank line.
const lines: string[] = [];
while (lines.length < 400) {
  const n = lines.length + 1;
  lines.push(`## Heading on line ${n}`, "", `Line ${n + 2} starts a paragraph`, `Line ${n + 3} continues it`, `Line ${n + 4} ends it`, "");
}
const note = lines.join("\n");

async function openSplit(page: Page): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Long.md", epoch: 1, text: note, profile: "all" });
  await receive(page, { type: "setMode", mode: "split" });
  await expect(page.locator("article.preview h2")).toHaveCount(67);
}

/** The 1-based source line named by the text at the top edge of a pane. */
function topLine(page: Page, pane: "editor" | "preview"): Promise<number> {
  return page.evaluate((which) => {
    const scroller = document.querySelector(which === "editor" ? ".cm-scroller" : "article.preview");
    if (!scroller) throw new Error(`no ${which} scroller`);
    const top = scroller.getBoundingClientRect().top;
    const candidates = which === "editor" ? scroller.querySelectorAll(".cm-line") : scroller.querySelectorAll("h2, p");
    for (const element of candidates) {
      if (element.getBoundingClientRect().bottom <= top + 1) continue;
      const match = /line (\d+)/i.exec(element.textContent ?? "");
      if (match) return Number(match[1]);
    }
    throw new Error(`nothing with a line number at the top of the ${which}`);
  }, pane);
}

function scrollTop(page: Page, selector: string): Promise<number> {
  return page.evaluate((s) => {
    const element = document.querySelector(s);
    if (!element) throw new Error(`no ${s}`);
    return element.scrollTop;
  }, selector);
}

// CodeMirror moves its own scroll position once it measures lines it had estimated, 2400 to 2464
// here with no preview at all, so the editor's settled line is checked rather than its offset.
test("scrolling the editor brings the preview to the same source line, and both then hold still", async ({ page }) => {
  await openSplit(page);
  await page.locator(".cm-scroller").evaluate((scroller) => scroller.scrollTo(0, 2400));
  await expect.poll(() => scrollTop(page, "article.preview")).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  const settled = [await scrollTop(page, ".cm-scroller"), await scrollTop(page, "article.preview")];
  const [editorLine, previewLine] = [await topLine(page, "editor"), await topLine(page, "preview")];
  expect(editorLine).toBeGreaterThan(50);
  expect(Math.abs(previewLine - editorLine)).toBeLessThanOrEqual(4);
  await page.waitForTimeout(300);
  expect([await scrollTop(page, ".cm-scroller"), await scrollTop(page, "article.preview")]).toEqual(settled);
});

test("scrolling the preview brings the editor to the same source line, and the editor's own correction does not scroll the preview back", async ({ page }) => {
  await openSplit(page);
  await page.locator("article.preview").evaluate((preview) => preview.scrollTo(0, 3000));
  await expect.poll(() => scrollTop(page, ".cm-scroller")).toBeGreaterThan(0);
  await page.waitForTimeout(200);
  const [previewLine, editorLine] = [await topLine(page, "preview"), await topLine(page, "editor")];
  expect(previewLine).toBeGreaterThan(50);
  expect(Math.abs(editorLine - previewLine)).toBeLessThanOrEqual(4);
  expect(await scrollTop(page, "article.preview")).toBe(3000);
});

test("opening a note in split mode with its caret far down lines the preview up with the editor", async ({ page }) => {
  await openSplit(page);
  const other = note.replaceAll("paragraph", "passage");
  const caret = other.indexOf("Line 303 starts");
  await receive(page, { type: "openDocument", id: "Other.md", epoch: 2, text: other, profile: "all", selection: { anchor: caret, head: caret } });
  await expect(page.locator("article.preview p").first()).toContainText("passage");
  await expect.poll(() => scrollTop(page, "article.preview")).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  const [editorLine, previewLine] = [await topLine(page, "editor"), await topLine(page, "preview")];
  expect(editorLine).toBeGreaterThan(250);
  expect(Math.abs(previewLine - editorLine)).toBeLessThanOrEqual(4);
});

test("entering split mode lines the preview up with the editor and leaves the editor where it was", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Long.md", epoch: 1, text: note, profile: "all" });
  await expect(page.locator(".cm-content")).toContainText("Line 3 starts");
  await page.locator(".cm-scroller").evaluate((scroller) => scroller.scrollTo(0, 2400));
  await page.waitForTimeout(300);
  const before = await scrollTop(page, ".cm-scroller");
  await receive(page, { type: "setMode", mode: "split" });
  await expect.poll(() => scrollTop(page, "article.preview")).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  const [editorLine, previewLine] = [await topLine(page, "editor"), await topLine(page, "preview")];
  expect(Math.abs(previewLine - editorLine)).toBeLessThanOrEqual(4);
  expect(await scrollTop(page, ".cm-scroller")).toBe(before);
});

// Blank lines add source lines and no preview height, so anchors measured before them would put
// the preview 40 lines off.
test("after lines are added above, the panes still match by line", async ({ page }) => {
  await openSplit(page);
  await page.locator(".cm-scroller").evaluate((scroller) => scroller.scrollTo(0, 2400));
  await expect.poll(() => scrollTop(page, "article.preview")).toBeGreaterThan(0);
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.type("Added line\n");
  for (let i = 0; i < 40; i += 1) await page.keyboard.press("Enter");
  await expect(page.locator("article.preview p").first()).toHaveText("Added line");
  // Typing scrolls the caret into view on the next frame, which would undo a scroll made sooner.
  await page.waitForTimeout(300);
  await page.locator(".cm-scroller").evaluate((scroller) => scroller.scrollTo(0, 2400));
  await page.waitForTimeout(300);
  const [editorLine, previewLine] = [await topLine(page, "editor"), await topLine(page, "preview")];
  expect(editorLine).toBeGreaterThan(50);
  expect(Math.abs(previewLine - editorLine)).toBeLessThanOrEqual(4);
});

test("after the panes narrow and the preview rewraps, the panes still match by line", async ({ page }) => {
  await openSplit(page);
  await page.locator(".cm-scroller").evaluate((scroller) => scroller.scrollTo(0, 2400));
  await expect.poll(() => scrollTop(page, "article.preview")).toBeGreaterThan(0);
  await page.setViewportSize({ width: 760, height: 720 });
  await page.waitForTimeout(300);
  await page.locator(".cm-scroller").evaluate((scroller) => scroller.scrollTo(0, 4000));
  await page.waitForTimeout(300);
  const [editorLine, previewLine] = [await topLine(page, "editor"), await topLine(page, "preview")];
  expect(editorLine).toBeGreaterThan(100);
  expect(Math.abs(previewLine - editorLine)).toBeLessThanOrEqual(4);
});
