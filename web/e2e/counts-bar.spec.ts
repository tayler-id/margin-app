import { expect, test } from "@playwright/test";
import { openEditorPage } from "./editor-page";

// SPEC "Panel anatomy", list footer (U7): the counts bar is the page's last 28 px with its
// hairline along the top, so it meets the native list footer's hairline in one line.
test("the counts bar is 28 px tall at the bottom of the page with its hairline along the top", async ({ page }) => {
  await openEditorPage(page);
  const bar = await page.evaluate(() => {
    const counts = document.querySelector<HTMLElement>(".counts");
    if (!counts) throw new Error("no counts bar");
    const rect = counts.getBoundingClientRect();
    const style = getComputedStyle(counts);
    return { height: rect.height, below: window.innerHeight - rect.bottom, border: style.borderTopWidth, line: style.borderTopStyle };
  });
  expect(bar).toEqual({ height: 28, below: 0, border: "1px", line: "solid" });
});
