import { expect, test } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// A note of several megabytes must not freeze the page while its counts run, which they do 150 ms
// after any change. A caret move starts the count with no edit, because opening and typing in a
// long note cost their own time, and the test counts the frames WebKit paints during the count.
test("the page keeps painting while a long note is counted", async ({ page }) => {
  await openEditorPage(page);
  const text = "Plain words in a long note, with some more of them to count.\n".repeat(80000);
  await receive(page, { type: "openDocument", id: "Long.md", epoch: 1, text, profile: "all" });
  await expect(page.locator(".counts")).toContainText("1,040,000 words", { timeout: 15000 });
  await page.locator(".cm-content").focus();
  const painted = page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const started = performance.now();
        let frames = 0;
        const tick = (now: number) => {
          if (now - started > 200) frames += 1;
          if (now - started > 500) resolve(frames);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
  await page.keyboard.press("ArrowRight");
  expect(await painted).toBeGreaterThan(5);
});
