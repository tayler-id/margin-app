import { expect, test } from "@playwright/test";
import { openEditorPage, receive } from "../editor-page";
import { percentile, record } from "./results";

// M14.17: the answers of a 500-line calc note are worked out again on every keystroke.
const kinds: readonly ((n: number) => string)[] = [
  (n) => `item ${n} = $${((n * 37) % 900) + 10}`,
  (n) => `item ${n} * 12 months`,
  (n) => `${n} km in miles`,
  (n) => `$${n * 3} a day for a week`,
  (n) => `${(n % 40) + 5}% off $${n * 20}`,
  (n) => `${n} EUR in USD at 1.08 USD/EUR`,
  (n) => `March ${(n % 27) + 1}, 2026 + ${n % 9} weeks`,
  (n) => `Groceries for week ${n}: $${(n * 13) % 200}.50 // weekly shop`,
  (n) => `prev + ${n}`,
  (n) => `${n} kg + ${n * 300} g`,
  () => "Some words about the plan, with no math in them at all.",
  (n) => `sqrt ${n * n} + ${n} ^ 2`,
];
const lines = Array.from({ length: 500 }, (_, n) => kinds[n % kinds.length]?.(n + 1) ?? "");
const note = ["---", "calc: true", "---", ...lines].join("\n");

test("calc re-evaluation per keystroke in a 500-line calc note", async ({ page }) => {
  test.setTimeout(120_000);
  await openEditorPage(page);
  const target = lines[250] ?? "";
  const middle = note.indexOf(target) + target.length;
  await receive(page, { type: "openDocument", epoch: 1, id: "Budget.md", text: note, profile: "all", selection: { anchor: middle, head: middle } });
  await expect(page.locator(".cm-answer").first()).toBeVisible();
  await page.locator(".cm-content").focus();
  await page.evaluate(() => {
    const durations: number[] = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntriesByName("calc-evaluate")) durations.push(entry.duration);
    }).observe({ type: "measure" });
    Object.assign(window, { __calc: durations });
  });
  const typed = " + 1".repeat(50);
  await page.keyboard.type(typed, { delay: 30 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __calc: number[] }).__calc.length)).toBe(typed.length);
  const durations = await page.evaluate(() => (window as unknown as { __calc: number[] }).__calc.splice(0));
  // The answer column draws only the lines in view, so this checks the note is a calc note at all.
  const answered = await page.locator(".cm-answer").count();
  if (answered < 10) throw new Error(`only ${answered} answers drawn, so the note is not a calc note`);
  // Typing into a declaration changes what the lines below read, so they are read again from there.
  const declaration = lines[252] ?? "";
  if (!declaration.includes(" = ")) throw new Error(`line 252 is not a declaration: ${declaration}`);
  const end = note.indexOf(declaration) + declaration.length;
  await receive(page, { type: "openDocument", epoch: 2, id: "Budget.md", text: note, profile: "all", selection: { anchor: end, head: end } });
  await expect(page.locator(".cm-answer").first()).toBeVisible();
  await page.locator(".cm-content").focus();
  // Opening the note again measures one evaluation of its own, which is not a keystroke.
  await page.evaluate(() => (window as unknown as { __calc: number[] }).__calc.splice(0));
  await page.keyboard.type("1234567890".repeat(5), { delay: 30 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __calc: number[] }).__calc.length)).toBe(50);
  const declared = await page.evaluate(() => (window as unknown as { __calc: number[] }).__calc);
  record("calc", {
    metric: "Calc re-evaluation per keystroke, 500-line calc note",
    value: percentile(durations, 95),
    unit: "ms",
    stat: "p95",
    note: `p50 ${percentile(durations, 50)} ms over ${durations.length} keystrokes; typing into a declaration ${percentile(declared, 95)} ms p95`,
    detail: { samples: durations.length, p50: percentile(durations, 50), max: Math.max(...durations), declarationP95: percentile(declared, 95), declarationMax: Math.max(...declared), lines: 500, timerResolutionMs: 1 },
  });
});
