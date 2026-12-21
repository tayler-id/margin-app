import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M16.7: ⌥⌘↑ and ⌥⌘↓ move the caret's section past its sibling, with the headings inside it, in one
// undo step.

const note = ["# Plan", "intro", "## One", "one", "### Deep", "deep", "## Two", "two", "# Next", "next"].join("\n");
const swapped = ["# Plan", "intro", "## Two", "two", "## One", "one", "### Deep", "deep", "# Next", "next"].join("\n");

async function open(page: Page, caret: number): Promise<void> {
  await receive(page, { type: "openDocument", id: "Plan.md", epoch: 1, text: note, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

const shown = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".cm-line")].map((line) => (line.textContent ?? "").replace(/…/g, "")).join("\n"));

test("⌥⌘↓ moves a section with its nested heading below its sibling, and one ⌘Z puts it back", async ({ page }) => {
  await openEditorPage(page);
  await open(page, note.indexOf("## One"));
  await page.keyboard.press("Meta+Alt+ArrowDown");
  expect(await shown(page)).toBe(swapped);
  await page.keyboard.type("X");
  expect(await shown(page)).toBe(swapped.replace("## One", "X## One"));
  await page.keyboard.press("Meta+z");
  await page.keyboard.press("Meta+z");
  expect(await shown(page)).toBe(note);
});

test("⌥⌘↑ moves a section above its sibling, and stops at its parent's first heading", async ({ page }) => {
  await openEditorPage(page);
  await open(page, note.indexOf("two"));
  await page.keyboard.press("Meta+Alt+ArrowUp");
  expect(await shown(page)).toBe(swapped);
  await page.keyboard.press("Meta+Alt+ArrowUp");
  expect(await shown(page)).toBe(swapped);
  await page.keyboard.press("Meta+Alt+ArrowDown");
  expect(await shown(page)).toBe(note);
});

test("a folded section moves folded", async ({ page }) => {
  await openEditorPage(page);
  await open(page, note.indexOf("## One"));
  await page.keyboard.press("Meta+Alt+BracketLeft");
  expect(await shown(page)).toBe(["# Plan", "intro", "## One", "## Two", "two", "# Next", "next"].join("\n"));
  await page.keyboard.press("Meta+Alt+ArrowDown");
  expect(await shown(page)).toBe(["# Plan", "intro", "## Two", "two", "## One", "# Next", "next"].join("\n"));
});

test("a section moved far down stays in view", async ({ page }) => {
  const long = ["## One", "one", "## Two", ...Array.from({ length: 300 }, (_, at) => `line ${at}`)].join("\n");
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Long.md", epoch: 1, text: long, profile: "all", selection: { anchor: 0, head: 0 } });
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+Alt+ArrowDown");
  await expect(page.locator(".cm-line", { hasText: /^## One$/ })).toBeInViewport();
});

test("AI-written text keeps its mark through a move, ⌘Z and ⇧⌘Z", async ({ page }) => {
  const text = ["## One", "one by ai", "## Two", "two"].join("\n");
  const at = text.indexOf("by ai");
  const stored = { from: at, to: at + 5, quote: "by ai", source: { kind: "ai", provider: "claude", model: "claude-opus-5-5", at: "2026-11-10T12:00:00.000Z" } };
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Ai.md", epoch: 1, text, profile: "all", selection: { anchor: 0, head: 0 }, authorship: [stored] });
  await receive(page, { type: "showAuthorship", shown: true });
  await page.locator(".cm-content").focus();
  const marked = page.locator(".cm-ai-text");
  await expect(marked).toHaveText("by ai");
  await page.keyboard.press("Meta+Alt+ArrowDown");
  expect(await shown(page)).toBe(["## Two", "two", "## One", "one by ai"].join("\n"));
  await expect(marked).toHaveText("by ai");
  await page.keyboard.press("Meta+z");
  expect(await shown(page)).toBe(text);
  await expect(marked).toHaveText("by ai");
  await page.keyboard.press("Meta+Shift+z");
  expect(await shown(page)).toBe(["## Two", "two", "## One", "one by ai"].join("\n"));
  await expect(marked).toHaveText("by ai");
});
