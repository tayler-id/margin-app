import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

async function open(page: Page, text: string): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all" });
}

const editor = (page: Page) => page.locator(".cm-editor");
const preview = (page: Page) => page.locator("article.preview");

test("⌘1, ⌘2 and ⌘3 modes show the editor, both, or the preview", async ({ page }) => {
  await open(page, "# Hi\n");
  await expect(editor(page)).toBeVisible();
  await expect(preview(page)).toBeHidden();
  await receive(page, { type: "setMode", mode: "split" });
  await expect(editor(page)).toBeVisible();
  await expect(preview(page)).toBeVisible();
  await receive(page, { type: "setMode", mode: "preview" });
  await expect(editor(page)).toBeHidden();
  await expect(preview(page)).toBeVisible();
  await receive(page, { type: "setMode", mode: "edit" });
  await expect(preview(page)).toBeHidden();
});

test("split mode is side by side from 651 points of editor area, which is a 900-point panel beside the list, and stacked below", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 500 });
  await open(page, "# Hi\n");
  await receive(page, { type: "setMode", mode: "split" });
  let [e, p] = [await editor(page).boundingBox(), await preview(page).boundingBox()];
  expect(p && e && p.x >= e.x + e.width - 1 && Math.abs(p.y - e.y) < 1, "side by side").toBe(true);
  await page.setViewportSize({ width: 600, height: 500 });
  [e, p] = [await editor(page).boundingBox(), await preview(page).boundingBox()];
  expect(p && e && p.y >= e.y + e.height - 1 && Math.abs(p.x - e.x) < 1, "stacked").toBe(true);
});

test("the preview renders the note, then math, code and diagrams load on first use under the page's CSP", async ({ page }) => {
  await open(page, "# Hi\n\nEuler $e^{i\\pi}+1=0$.\n\n```js\nconst x = 1;\n```\n\n```mermaid\ngraph TD; A-->B\n```\n");
  await receive(page, { type: "setMode", mode: "split" });
  await expect(preview(page).locator('h1[id="hi"]')).toHaveText("Hi");
  await expect(preview(page).locator(".math-inline .katex")).toHaveCount(1, { timeout: 5000 });
  await expect(preview(page).locator("pre.shiki")).toHaveCount(1, { timeout: 5000 });
  await expect(preview(page).locator(".mermaid-diagram svg")).toHaveCount(1, { timeout: 10000 });
});

test("typing in split mode updates the preview, and edit mode renders nothing", async ({ page }) => {
  await open(page, "first\n");
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.type("## Typed");
  await page.waitForTimeout(100);
  expect(await preview(page).innerHTML(), "edit mode never renders").toBe("");
  await receive(page, { type: "setMode", mode: "split" });
  await page.keyboard.type(" more");
  await expect(preview(page).locator("h2")).toHaveText("Typed more");
});

test("editing a paragraph keeps the rendered math and diagram nodes in place, in other blocks and in the paragraph being edited", async ({ page }) => {
  await open(page, "Euler $e^{i\\pi}+1=0$.\n\n```mermaid\ngraph TD; A-->B\n```\n\nedit here\n");
  await receive(page, { type: "setMode", mode: "split" });
  await expect(preview(page).locator(".math-inline .katex")).toHaveCount(1, { timeout: 5000 });
  await expect(preview(page).locator(".mermaid-diagram svg")).toHaveCount(1, { timeout: 10000 });
  await page.evaluate(() => {
    const keep = window as unknown as { keptMath?: Element | null; keptDiagram?: Element | null };
    keep.keptMath = document.querySelector("article.preview .math-inline .katex");
    keep.keptDiagram = document.querySelector("article.preview .mermaid-diagram svg");
  });
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.type(" and more");
  await expect(preview(page).locator("p").last()).toHaveText("edit here and more");
  expect(await page.evaluate(() => {
    const keep = window as unknown as { keptMath?: Element | null; keptDiagram?: Element | null };
    return [keep.keptMath?.isConnected, keep.keptDiagram?.isConnected];
  })).toEqual([true, true]);
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.press("End");
  await page.keyboard.type(" Yes.");
  await expect(preview(page).locator("p").first()).toContainText("Yes.");
  expect(await page.evaluate(() => (window as unknown as { keptMath?: Element | null }).keptMath?.isConnected)).toBe(true);
});
