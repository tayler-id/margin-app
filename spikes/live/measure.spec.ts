import { readFileSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { test, type Page } from "@playwright/test";

const here = import.meta.dirname;
const dist = join(here, "dist");
const note = readFileSync(join(here, "..", "..", "tools", "shot-notes", "Showcase.md"), "utf8");
const origin = "https://live.test";
const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };

interface Click {
  at: number;
  caretError: number;
  shiftX: number;
  shiftY: number;
  underPointerError: number;
}

async function load(page: Page, mode: string): Promise<void> {
  await page.setViewportSize({ width: 620, height: 2600 });
  await page.route(`${origin}/**`, async (route) => {
    const path = normalize(new URL(route.request().url()).pathname).replace(/^\/+/, "") || "index.html";
    const body = readFileSync(join(dist, path));
    await route.fulfill({ body, contentType: types[extname(path)] ?? "application/octet-stream" });
  });
  await page.goto(`${origin}/index.html?mode=${mode}`);
  await page.waitForFunction(() => "spike" in window);
  await page.evaluate((text) => (window as never as { spike: { open(text: string): void } }).spike.open(text), note);
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

interface Walk {
  steps: number;
  reflows: number;
  largestEndShift: number;
  largestCaretStep: number;
}

const results: Record<string, { clicks: number; caretError: number; shiftX: number; shiftY: number; underPointerError: number; moved: number; walk?: Walk; detail: Click[] }> = {};

/** Walks the caret across Showcase's heaviest line with → and counts how often the line reflows under it. */
async function walkLine(page: Page): Promise<Walk> {
  type Box = { left: number; top: number; right: number };
  const read = () =>
    page.evaluate(() => {
      const { spike } = window as never as { spike: { head(): number; box(at: number): Box; view: { state: { doc: { line(n: number): { to: number } } } } } };
      const end = spike.view.state.doc.line(7).to - 1;
      const head = spike.head();
      return { head, end: spike.box(end), caret: spike.box(Math.min(head, end)) };
    });
  const { to } = await page.evaluate(() => (window as never as { spike: { startOfLine(n: number): { from: number; to: number } } }).spike.startOfLine(7));
  let previous = await read();
  const walk: Walk = { steps: 0, reflows: 0, largestEndShift: 0, largestCaretStep: 0 };
  while (previous.head < to && walk.steps < 600) {
    await page.keyboard.press("ArrowRight");
    const now = await read();
    walk.steps += 1;
    const shift = Math.abs(now.end.left - previous.end.left) + Math.abs(now.end.top - previous.end.top);
    if (shift > 0.5) walk.reflows += 1;
    walk.largestEndShift = Math.max(walk.largestEndShift, shift);
    if (now.caret.top === previous.caret.top) walk.largestCaretStep = Math.max(walk.largestCaretStep, Math.abs(now.caret.left - previous.caret.left));
    previous = now;
  }
  return walk;
}

for (const mode of ["line", "span"]) {
  test(`measure ${mode} reveal`, async ({ page }) => {
    await load(page, mode);
    const targets = await page.evaluate(() => (window as never as { spike: { targets(count: number): number[] } }).spike.targets(40));
    if (targets.length < 40) throw new Error(`only ${targets.length} targets`);
    const clicks: Click[] = [];
    for (const at of targets) {
      const before = await page.evaluate((target) => {
        const { spike } = window as never as { spike: { park(): void; box(at: number): { left: number; right: number; top: number; bottom: number } } };
        spike.park();
        return spike.box(target);
      }, at);
      const x = before.left + (before.right - before.left) * 0.25;
      const y = (before.top + before.bottom) / 2;
      await page.mouse.click(x, y);
      await page.waitForTimeout(20);
      const after = await page.evaluate(
        ({ target, px, py }) => {
          const { spike } = window as never as { spike: { head(): number; box(at: number): { left: number; top: number }; under(x: number, y: number): number | null } };
          return { head: spike.head(), box: spike.box(target), under: spike.under(px, py) };
        },
        { target: at, px: x, py: y },
      );
      clicks.push({
        at,
        caretError: Math.abs(after.head - at),
        shiftX: Math.abs(after.box.left - before.left),
        shiftY: Math.abs(after.box.top - before.top),
        underPointerError: after.under === null ? 999 : Math.abs(after.under - at),
      });
    }
    results[mode] = {
      clicks: clicks.length,
      caretError: median(clicks.map(({ caretError }) => caretError)),
      shiftX: median(clicks.map(({ shiftX }) => shiftX)),
      shiftY: median(clicks.map(({ shiftY }) => shiftY)),
      underPointerError: median(clicks.map(({ underPointerError }) => underPointerError)),
      moved: clicks.filter(({ shiftX, shiftY }) => shiftX + shiftY > 0.5).length,
      detail: clicks,
    };
    const entry = results[mode];
    if (entry) entry.walk = await walkLine(page);
    await page.evaluate(() => {
      const { spike } = window as never as { spike: { view: { dispatch(spec: unknown): void; state: { doc: { line(n: number): { from: number } } } } } };
      spike.view.dispatch({ selection: { anchor: spike.view.state.doc.line(7).from + 30 } });
    });
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(here, `reveal-${mode}.png`), clip: { x: 0, y: 0, width: 620, height: 520 } });
    writeFileSync(join(here, "results.json"), `${JSON.stringify(results, null, 1)}\n`);
  });
}
