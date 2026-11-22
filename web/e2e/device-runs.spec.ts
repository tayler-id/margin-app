import { expect, test } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M37.4: running code and queries stay on the Mac (D55), so a device that says it runs neither shows
// no Run on a code block or a SQL block, and ⌘⇧↩ runs nothing there.

const note = "---\nconnection: local\n---\n\n```python\nprint(6 * 7)\n```\n\n```sql\nSELECT 1;\n```\n";
const settings = { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: false };

test("the Mac shows Run on a code block and a SQL block", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings });
  await receive(page, { type: "openDocument", id: "Run.md", epoch: 1, text: note, profile: "all" });
  await expect(page.locator(".cm-query-run")).toHaveCount(2);
  await page.locator(".cm-line", { hasText: "print(6 * 7)" }).click();
  await page.keyboard.press("Meta+Shift+Enter");
  await expect(page.getByRole("dialog", { name: "Run Code" })).toHaveCount(1);
});

test("a device that runs nothing shows no Run, and the run key sends nothing", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: { ...settings, runsCode: false } });
  await receive(page, { type: "openDocument", id: "Run.md", epoch: 1, text: note, profile: "all" });
  await page.locator(".cm-line", { hasText: "print(6 * 7)" }).click();
  await page.waitForTimeout(600);
  await expect(page.locator(".cm-query-run")).toHaveCount(0);
  await page.keyboard.press("Meta+Shift+Enter");
  // A run on the Mac asks first in this sheet, before it sends anything, so the sheet staying shut is the proof.
  await page.waitForTimeout(300);
  await expect(page.getByRole("dialog", { name: "Run Code" })).toHaveCount(0);
  const sent = (await page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent)).map(({ type }) => type);
  expect(sent.filter((type) => type === "runCode" || type === "runQuery" || type === "queryTarget")).toEqual([]);
});
