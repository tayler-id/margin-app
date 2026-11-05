import { expect, test } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// The page's font-src is 'self', so a font the build inlines as a data: URL never loads.
test("the page's policy refuses nothing the page itself ships", async ({ page }) => {
  const refused: string[] = [];
  page.on("console", (message) => {
    if (message.text().startsWith("Refused to load")) refused.push(message.text().slice(0, 60));
  });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "$$\\left( \\sum_{k=1}^{n} \\frac{k}{2} \\right)$$\n", profile: "all" });
  await receive(page, { type: "setMode", mode: "preview" });
  await page.locator(".preview .katex").first().waitFor();
  await page.waitForTimeout(300);
  expect(refused).toEqual([]);
});
