import { expect, test, type Page } from "@playwright/test";
import { markdownNote } from "../corpus";
import { openEditorPage, receive } from "../editor-page";
import { percentile, record } from "./results";

// M27.12: a 1,000-row result under a block in a 1 MB note, and typing right below it.
const half = markdownNote(512 * 1024);
const note = `---\nconnection: dev\n---\n${half}\n\n\`\`\`sql\nSELECT * FROM rows;\n\`\`\`\n\nTyping goes here.\n\n${half}`;
const reply = {
  columns: ["id", "title", "made", "score"],
  rows: Array.from({ length: 1000 }, (_, at) => [String(at + 1), `Row number ${at + 1}`, "2026-11-07 12:00:00", String((at * 7) % 100)]),
  truncated: true,
};

async function openWithABlock(page: Page, hold: boolean): Promise<void> {
  await page.setViewportSize({ width: 900, height: 900 });
  await openEditorPage(page);
  await page.evaluate(
    ({ held, answer }) => {
      const scope = window as unknown as { __release?: () => void; webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } };
      const margin = scope.webkit.messageHandlers.margin;
      const original = margin.postMessage;
      margin.postMessage = (message) => {
        const sent = original(message);
        if (message.type === "queryTarget") return Promise.resolve({ target: { name: "dev", engine: "sqlite", environment: "development", allowWrites: false } });
        if (message.type === "runQuery") return held ? new Promise((resolve) => (scope.__release = () => resolve(answer))) : Promise.resolve(answer);
        return sent;
      };
    },
    { held: hold, answer: reply },
  );
  const caret = note.indexOf("SELECT * FROM rows") + 3;
  await receive(page, { type: "setSettings", settings: { profile: "github", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: false } });
  await receive(page, { type: "openDocument", epoch: 1, id: "Rows.md", text: note, profile: "github", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-line", { hasText: "SELECT * FROM rows" }).click();
  await page.keyboard.press("Meta+Shift+Enter");
}

const result = (page: Page) => page.getByRole("region", { name: "Query result" });

async function typeBelowTheResult(page: Page): Promise<void> {
  await page.locator(".cm-line", { hasText: "Typing goes here." }).click();
  await page.keyboard.press("End");
}

test("keystroke handling in a 1 MB note with a 1,000-row result open", async ({ page }) => {
  test.setTimeout(180_000);
  await openWithABlock(page, false);
  await expect(result(page).locator("tbody tr")).toHaveCount(1000);
  await typeBelowTheResult(page);
  await expect(result(page)).toBeInViewport();
  await page.evaluate(() => {
    const samples: number[] = [];
    let start = 0;
    let frameStart = 0;
    addEventListener("keydown", () => {
      start = performance.now();
      requestAnimationFrame(() => (frameStart = performance.now()));
    }, true);
    addEventListener("input", () => {
      queueMicrotask(() => {
        void document.body.offsetHeight;
        const inputWork = performance.now() - start;
        requestAnimationFrame(() => {
          void document.body.offsetHeight;
          samples.push(inputWork + (performance.now() - frameStart));
        });
      });
    });
    Object.assign(window, { __keystrokes: samples });
  });
  await page.keyboard.type(" the quick brown fox jumps over the lazy dog".repeat(46).slice(0, 2000), { delay: 20 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __keystrokes: number[] }).__keystrokes.length)).toBe(2000);
  await expect(result(page)).toBeInViewport();
  await expect(result(page).locator("tbody tr")).toHaveCount(1000);
  const samples = await page.evaluate(() => (window as unknown as { __keystrokes: number[] }).__keystrokes);
  record("keystroke-result", {
    metric: "Keystroke handling in the editor, 1 MB note, 1,000-row result open",
    value: percentile(samples, 95),
    unit: "ms",
    stat: "p95",
    detail: { samples: samples.length, p50: percentile(samples, 50), max: Math.max(...samples), rows: 1000 },
  });
});

test("long tasks while typing as a 1,000-row result arrives", async ({ page }) => {
  test.setTimeout(180_000);
  await openWithABlock(page, true);
  await expect(result(page)).toBeAttached();
  await typeBelowTheResult(page);
  await page.evaluate(() => {
    const gaps: number[] = [];
    let last = performance.now();
    const beat = () => {
      const now = performance.now();
      gaps.push(now - last);
      last = now;
      setTimeout(beat, 4);
    };
    setTimeout(beat, 4);
    Object.assign(window, { __gaps: gaps });
  });
  const started = Date.now();
  let released = false;
  while (Date.now() - started < 30_000) {
    if (!released && Date.now() - started > 10_000) {
      await page.evaluate(() => (window as unknown as { __release?: () => void }).__release?.());
      released = true;
    }
    await page.keyboard.type(" typing while the server answers", { delay: 100 });
  }
  await expect(result(page).locator("tbody tr")).toHaveCount(1000);
  const gaps = await page.evaluate(() => (window as unknown as { __gaps: number[] }).__gaps);
  if (gaps.length < 1000) throw new Error(`the heartbeat ran only ${gaps.length} times in 30 s`);
  record("long-tasks-result", {
    metric: "Long tasks while typing for 30 s, a 1,000-row result arriving",
    value: Math.max(...gaps),
    unit: "ms",
    stat: "longest main-thread gap",
    detail: { beats: gaps.length, over50: gaps.filter((gap) => gap > 50).length, p99: percentile(gaps, 99) },
  });
});
