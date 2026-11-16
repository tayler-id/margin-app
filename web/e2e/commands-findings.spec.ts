import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.391: the editor's commands that earlier reviews passed on.

const flushed = async (page: Page) => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;

// M21-P3-4: a preview is for the caret in the abbreviation, which a blurred editor does not show.
test("an abbreviation's preview goes when the editor loses focus and comes back with it", async ({ page }) => {
  await openEditorPage(page);
  const text = "```sql\ntable:users>id:uuid.pk";
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 1, text, profile: "all", selection: { anchor: text.length, head: text.length } });
  await page.locator(".cm-content").focus();
  await expect(page.locator(".cm-abbrev-tip")).toBeVisible();
  // Focus goes to a field of the page's own, so the editor loses it whatever held focus before.
  await page.evaluate(() => {
    const field = document.createElement("input");
    field.setAttribute("aria-label", "Elsewhere");
    document.body.append(field);
    field.focus();
  });
  await expect(page.locator(".cm-abbrev-tip")).toHaveCount(0);
  await page.locator(".cm-content").focus();
  await expect(page.locator(".cm-abbrev-tip")).toBeVisible();
});

// M24.394's run: a preview drawn as a note opened stayed when the editor lost focus before it noticed having it, so no change of focus came to take it away.
test("a note that opens with the caret in an abbreviation shows no preview while the editor lacks focus", async ({ page }) => {
  await openEditorPage(page);
  const text = "```sql\ntable:users>id:uuid.pk";
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 1, text, profile: "all", selection: { anchor: text.length, head: text.length } });
  await page.evaluate(() => {
    const field = document.createElement("input");
    field.setAttribute("aria-label", "Elsewhere");
    document.body.append(field);
    const content = document.querySelector(".cm-content");
    if (!(content instanceof HTMLElement)) throw new Error("no editor content");
    content.focus();
    field.focus();
  });
  await page.waitForTimeout(200);
  await expect(page.locator(".cm-abbrev-tip")).toHaveCount(0);
  await page.locator(".cm-content").focus();
  await expect(page.locator(".cm-abbrev-tip")).toBeVisible();
});

// M23.7: Claude's question before a send had buttons only, so a keyboard user had to click.
test("⌘Return sends what Claude's question shows, as Send does, and the Send button names the key", async ({ page }) => {
  const claude = { model: "claude-opus-5-5", rates: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, pricesDate: "2026-10-06" };
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text: "# One\n\nFirst section here with some words\n", profile: "all" });
  await receive(page, { type: "setAI", enabled: true, claude });
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Rewrite" }).click();
  const proposal = page.getByRole("region", { name: "AI proposal" });
  await expect(proposal.getByRole("button", { name: "Send" })).toHaveAttribute("title", "Send ⌘↩");
  await page.keyboard.press("Meta+Enter");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent.filter(({ type }) => type === "aiRun").length)).toBe(1);
});

// M18.3: Return typed as fast as the letters before it picks the row the list shows.
test("a slash command typed and picked with Return at once is put in", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "", profile: "all" });
  await page.locator(".cm-content").focus();
  await page.keyboard.type("/quote");
  await page.keyboard.press("Enter");
  expect(await flushed(page)).toBe("> ");
});
