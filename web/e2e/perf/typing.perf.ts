import { expect, test, type Page } from "@playwright/test";
import { markdownNote } from "../corpus";
import { openEditorPage, receive } from "../editor-page";
import { percentile, record } from "./results";

const megabyte = markdownNote(1024 * 1024);

async function openMegabyteNoteWithCaretInTheMiddle(page: Page, hideSyntax: boolean, editWithoutMarks = false, complete = false): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: { profile: "github", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax, editWithoutMarks } });
  // M41.11: with Complete as I Type on, every keystroke restarts its 600 ms pause.
  if (complete) await receive(page, { type: "setAI", enabled: true, complete: true });
  const middle = Math.floor(megabyte.length / 2);
  await receive(page, { type: "openDocument", epoch: 1, id: "Big.md", text: megabyte, profile: "github", selection: { anchor: middle, head: middle } });
  await page.locator(".cm-cursorLayer, .cm-content").first().waitFor();
  const box = await page.locator(".cm-scroller").boundingBox();
  if (!box) throw new Error("no editor scroller");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  // A probe that thinks hidden syntax is on and measures it off would pass for the wrong reason.
  const drawn = await page.locator(".cm-content").evaluate((node) => node.textContent ?? "");
  const shown = /\*\*|\[[^\]]*\]\(/.test(drawn.split("\n")[0] ?? "");
  if (!hideSyntax && !shown) throw new Error("no marks in view, so this note cannot tell the two runs apart");
}

// Hidden syntax rebuilds its decorations on every caret move, so both settings stay measured.
for (const [hideSyntax, editWithoutMarks, suffix, label, complete] of [
  [false, false, "", "", false],
  [true, false, "-hidden", ", hidden syntax on", false],
  [true, true, "-without-marks", ", Edit Without Marks on", false],
  [false, false, "-complete", ", Complete as I Type on", true],
] as const) {
test(`keystroke handling in a 1 MB note${label}`, async ({ page }) => {
  test.setTimeout(180_000);
  await openMegabyteNoteWithCaretInTheMiddle(page, hideSyntax, editWithoutMarks, complete);
  await page.evaluate(() => {
    // Busy time per keystroke: from keydown until CodeMirror's DOM, style and layout are
    // updated, plus the frame work in the next animation frame. Idle time waiting for that
    // frame is left out, since the budget is about work the keystroke causes. `elapsed` keeps
    // keydown to the end of that frame callback, idle wait included, for comparison.
    const samples: number[] = [];
    const elapsed: number[] = [];
    let start = 0;
    let frameStart = 0;
    addEventListener("keydown", () => {
      start = performance.now();
      requestAnimationFrame(() => (frameStart = performance.now()));
    }, true);
    addEventListener("input", () => {
      queueMicrotask(() => {
        void document.body.offsetHeight;
        const keydown = start;
        const inputWork = performance.now() - keydown;
        requestAnimationFrame(() => {
          void document.body.offsetHeight;
          const now = performance.now();
          samples.push(inputWork + (now - frameStart));
          elapsed.push(now - keydown);
        });
      });
    });
    Object.assign(window, { __keystrokes: samples, __elapsed: elapsed });
  });
  const text = "the quick brown fox jumps over the lazy dog ".repeat(46).slice(0, 2000);
  await page.keyboard.type(text, { delay: 20 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __keystrokes: number[] }).__keystrokes.length)).toBe(2000);
  await expect(page.locator(".cm-content")).toContainText("jumps over the lazy dog the quick brown fox");
  const { samples, elapsed } = await page.evaluate(() => {
    const w = window as unknown as { __keystrokes: number[]; __elapsed: number[] };
    return { samples: w.__keystrokes, elapsed: w.__elapsed };
  });
  expect(elapsed.length).toBe(samples.length);
  record(`keystroke${suffix}`, {
    metric: `Keystroke handling in the editor, 1 MB note${label}`,
    value: percentile(samples, 95),
    unit: "ms",
    stat: "p95",
    note: `elapsed keydown to next frame ${percentile(elapsed, 95)} ms p95`,
    // WebKit rounds performance.now() to 1 ms, so each sample carries up to 1 ms of rounding.
    detail: {
      samples: samples.length,
      p50: percentile(samples, 50),
      max: Math.max(...samples),
      elapsedP50: percentile(elapsed, 50),
      elapsedP95: percentile(elapsed, 95),
      elapsedMax: Math.max(...elapsed),
      noteBytes: new TextEncoder().encode(megabyte).length,
      timerResolutionMs: 1,
    },
  });
});

test(`long tasks while typing for 60 s${label}`, async ({ page }) => {
  test.setTimeout(180_000);
  await openMegabyteNoteWithCaretInTheMiddle(page, hideSyntax, editWithoutMarks, complete);
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    // WebKit has no longtask entries, so a 4 ms timer heartbeat measures how long the main
    // thread went without running it. A gap over 50 ms is a long task.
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
  const sentence = "Typing a note at a steady pace to watch the main thread. ";
  const started = Date.now();
  let keys = 0;
  while (Date.now() - started < 60_000) {
    await page.keyboard.type(sentence, { delay: 100 });
    await page.keyboard.press("Enter");
    keys += sentence.length + 1;
  }
  const gaps = await page.evaluate(() => (window as unknown as { __gaps: number[] }).__gaps);
  if (gaps.length < 1000) throw new Error(`the heartbeat ran only ${gaps.length} times in 60 s`);
  const longest = Math.max(...gaps);
  record(`long-tasks${suffix}`, {
    metric: `Long tasks while typing for 60 s${label}`,
    value: longest,
    unit: "ms",
    stat: "longest main-thread gap",
    detail: { keys, beats: gaps.length, over50: gaps.filter((g) => g > 50).length, p99: percentile(gaps, 99) },
  });
});
}

/** Opens a proposal on the first paragraph, and feeds it from a timer while the test types below. */
async function streamAProposal(page: Page): Promise<void> {
  await receive(page, { type: "setAI", enabled: true });
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Meta+j");
  await page.locator(".palette-row", { hasText: "Rewrite" }).click();
  await page.locator(".cm-proposal").waitFor();
  await page.evaluate(() => {
    const margin = (window as unknown as { margin: { receive(message: unknown): Promise<unknown> } }).margin;
    const fed = { count: 0 };
    Object.assign(window, { __fed: fed });
    setInterval(() => {
      fed.count += 1;
      void margin.receive({ type: "aiText", run: 1, text: "Some more of the reply arrives. " });
    }, 50);
  });
  const box = await page.locator(".cm-scroller").boundingBox();
  if (!box) throw new Error("no editor scroller");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 40);
}

test("keystroke handling in a 1 MB note while a reply streams into a proposal", async ({ page }) => {
  test.setTimeout(180_000);
  await openMegabyteNoteWithCaretInTheMiddle(page, false);
  await streamAProposal(page);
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
  await page.keyboard.type("the quick brown fox jumps over the lazy dog ".repeat(12).slice(0, 500), { delay: 20 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __keystrokes: number[] }).__keystrokes.length)).toBe(500);
  const samples = await page.evaluate(() => (window as unknown as { __keystrokes: number[] }).__keystrokes);
  const chunks = await page.evaluate(() => (window as unknown as { __fed: { count: number } }).__fed.count);
  if (chunks < 100) throw new Error(`only ${chunks} chunks arrived, so this measured plain typing`);
  record("keystroke-ai", {
    metric: "Keystroke handling in the editor, 1 MB note, AI reply streaming",
    value: percentile(samples, 95),
    unit: "ms",
    stat: "p95",
    detail: { samples: samples.length, p50: percentile(samples, 50), max: Math.max(...samples), chunks },
  });
});

test("long tasks while typing for 60 s while a reply streams into a proposal", async ({ page }) => {
  test.setTimeout(180_000);
  await openMegabyteNoteWithCaretInTheMiddle(page, false);
  await streamAProposal(page);
  await page.waitForTimeout(1000);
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
  while (Date.now() - started < 60_000) {
    await page.keyboard.type("Typing a note at a steady pace to watch the main thread. ", { delay: 100 });
    await page.keyboard.press("Enter");
  }
  const gaps = await page.evaluate(() => (window as unknown as { __gaps: number[] }).__gaps);
  if (gaps.length < 1000) throw new Error(`the heartbeat ran only ${gaps.length} times in 60 s`);
  record("long-tasks-ai", {
    metric: "Long tasks while typing for 60 s, AI reply streaming",
    value: Math.max(...gaps),
    unit: "ms",
    stat: "longest main-thread gap",
    detail: { beats: gaps.length, over50: gaps.filter((gap) => gap > 50).length, p99: percentile(gaps, 99) },
  });
});
