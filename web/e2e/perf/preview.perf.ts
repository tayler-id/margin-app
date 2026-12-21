import { expect, test, type Page } from "@playwright/test";
import { mixedNote } from "../corpus";
import { openEditorPage, receive } from "../editor-page";
import { percentile, record } from "./results";

const mixed = mixedNote(2000);

/** M38.2: the mixed note with ten HTML blocks, each a styled card whose script counts clicks, put in at blank lines through it. */
function withHTMLBlocks(note: string, count: number): string {
  const lines = note.split("\n");
  const card = (n: number) => ["```{=html}", `<style>.card { padding: 8px 12px; border-radius: 8px; background: #f2f2f2; }</style>`, `<div class="card"><b>Card ${n}</b> <button>Count</button> <span>0</span></div>`, "<script>const span = document.querySelector('span'); document.querySelector('button').onclick = () => (span.textContent = String(Number(span.textContent) + 1));</script>", "```", ""];
  const blanks = lines.flatMap((line, index) => (line === "" && index > 10 ? [index] : []));
  const at = Array.from({ length: count }, (_, n) => blanks[Math.floor(((n + 0.5) * blanks.length) / count)] ?? 0);
  for (const [n, index] of [...at.entries()].reverse()) lines.splice(index + 1, 0, ...card(n + 1));
  return lines.join("\n");
}

test("preview update in a 2,000-line mixed note", async ({ page }) => {
  await probe(page, mixed, { file: "preview", metric: "Preview update, 2,000-line mixed note", htmlBlocks: 0 });
});

test("preview update in a 2,000-line mixed note with 10 HTML blocks", async ({ page }) => {
  await probe(page, withHTMLBlocks(mixed, 10), { file: "preview-html", metric: "Preview update, 2,000-line mixed note, 10 HTML blocks", htmlBlocks: 10 });
});

async function probe(page: Page, note: string, { file, metric, htmlBlocks }: { file: string; metric: string; htmlBlocks: number }): Promise<void> {
  test.setTimeout(180_000);
  const diagrams = note.split("\n").filter((line) => line === "```mermaid").length;
  if (note.split("\n").length - 6 * htmlBlocks !== 2001 || diagrams === 0) throw new Error(`the note has ${note.split("\n").length - 1} lines and ${diagrams} diagrams`);
  await openEditorPage(page);
  const caret = note.indexOf("Edit here.") + "Edit here.".length;
  await receive(page, { type: "openDocument", epoch: 1, id: "Mixed.md", text: note, profile: "all", selection: { anchor: caret, head: caret } });
  await receive(page, { type: "setMode", mode: "split" });
  const preview = page.locator("article.preview");
  await expect(preview.locator(".mermaid-diagram svg")).toHaveCount(diagrams, { timeout: 60_000 });
  await expect(preview.locator(".math-inline:not([data-rendered]), .math-display:not([data-rendered]), pre > code.language-ts, pre > code.language-python")).toHaveCount(0, { timeout: 60_000 });
  // Each block's frame has drawn and taken its height before typing starts.
  await expect(preview.locator("iframe.html-frame")).toHaveCount(htmlBlocks, { timeout: 60_000 });
  await expect.poll(() => preview.locator("iframe.html-frame").evaluateAll((frames) => frames.filter((frame) => frame.getBoundingClientRect().height > 0).length), { timeout: 60_000 }).toBe(htmlBlocks);
  await receive(page, { type: "runCommand", name: "focus" });
  await page.waitForTimeout(500);

  await page.evaluate(() => {
    // Busy time per keystroke, as in the keystroke probe: keydown to the microtask after `input`,
    // plus the next frame from its first callback until the morph is done and layout is flushed.
    // The flush runs in a MutationObserver callback, which fires right after the frame callback
    // that morphed the preview. A keystroke that leaves the HTML as it was, such as a space at the
    // end of a paragraph, mutates nothing, so its frame ends where main.ts's `preview-update`
    // measure ends. The idle wait for the frame is left out and kept as `elapsed`.
    type Key = { keydown: number; input: number; frame: number; morphed: number };
    const keys: Key[] = [];
    const updates: { start: number; end: number }[] = [];
    const article = document.querySelector("article.preview");
    if (!article) throw new Error("no preview");
    addEventListener("keydown", () => {
      const key: Key = { keydown: performance.now(), input: Number.NaN, frame: Number.NaN, morphed: Number.NaN };
      keys.push(key);
      requestAnimationFrame(() => (key.frame = performance.now()));
    }, true);
    addEventListener("input", () => {
      const key = keys.at(-1);
      queueMicrotask(() => {
        void document.body.offsetHeight;
        if (key) key.input = performance.now() - key.keydown;
      });
    });
    new MutationObserver(() => {
      const key = keys.at(-1);
      if (!key || Number.isNaN(key.frame) || !Number.isNaN(key.morphed)) return;
      void document.body.offsetHeight;
      key.morphed = performance.now();
    }).observe(article, { subtree: true, childList: true, characterData: true, attributes: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntriesByName("preview-update")) updates.push({ start: entry.startTime, end: entry.startTime + entry.duration });
    }).observe({ type: "measure" });
    Object.assign(window, { __keys: keys, __updates: updates });
  });
  const typed = " and a few more words typed into the middle of the note".repeat(6).slice(0, 300);
  await page.keyboard.type(typed, { delay: 50 });
  await expect(preview.getByText(`Edit here.${typed}`, { exact: true })).toBeVisible();
  await page.waitForTimeout(300);
  const { keys, updates } = await page.evaluate(() => {
    const w = window as unknown as { __keys: { keydown: number; input: number; frame: number; morphed: number }[]; __updates: { start: number; end: number }[] };
    return { keys: w.__keys, updates: w.__updates };
  });
  const ends = keys.map((key, index) => {
    if (!Number.isNaN(key.morphed)) return key.morphed;
    const before = keys[index + 1]?.keydown ?? Number.POSITIVE_INFINITY;
    return updates.find((update) => update.start >= key.frame && update.start < before)?.end ?? Number.NaN;
  });
  const incomplete = keys.filter((key, index) => [key.input, key.frame, ends[index] ?? Number.NaN].some(Number.isNaN));
  if (keys.length !== typed.length || incomplete.length > 0) throw new Error(`${keys.length} keystrokes recorded for ${typed.length} typed, ${incomplete.length} without a preview update`);
  if (updates.length < typed.length) throw new Error(`${updates.length} preview updates for ${typed.length} keystrokes`);
  const busy = keys.map((key, index) => key.input + ((ends[index] ?? Number.NaN) - key.frame));
  const elapsed = keys.map((key, index) => (ends[index] ?? Number.NaN) - key.keydown);
  const renderToMorph = updates.map((update) => update.end - update.start);
  const unchanged = keys.filter((key) => Number.isNaN(key.morphed)).length;
  record(file, {
    metric,
    value: percentile(busy, 95),
    unit: "ms",
    stat: "p95",
    note: `render to morph ${percentile(renderToMorph, 95)} ms p95; elapsed keydown to morph ${percentile(elapsed, 95)} ms p95`,
    detail: {
      samples: busy.length,
      p50: percentile(busy, 50),
      max: Math.max(...busy),
      renderToMorphP50: percentile(renderToMorph, 50),
      renderToMorphP95: percentile(renderToMorph, 95),
      keystrokesThatLeftTheHtmlAlone: unchanged,
      elapsedP95: percentile(elapsed, 95),
      lines: 2000,
      // All is the default profile, and the slowest to parse.
      profileAll: 1,
      diagrams,
      htmlBlocks,
      timerResolutionMs: 1,
    },
  });
}
