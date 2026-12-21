import { expect, test } from "@playwright/test";
import { openEditorPage, receive } from "../editor-page";
import { percentile, record } from "./results";

// M36.F4: once Review has loaded TypeScript's grammar, the schema check parses each code block
// that changed, so a keystroke in a long block costs a parse of the whole block.

const lines = 2_000;
const body = Array.from({ length: lines }, (_, at) =>
  at % 20 === 0 ? `const q${at} = \`SELECT id, name FROM users WHERE id = \${id${at}} ORDER BY id\`;` : `function f${at}(a: number): number { return a + ${at}; }`,
).join("\n");
const note = `# Code\n\n\`\`\`ts\n// Edit here\n${body}\n\`\`\`\n`;

test("schema check on a 2,000-line TypeScript block", async ({ page }) => {
  test.setTimeout(300_000);
  await openEditorPage(page);
  const caret = note.indexOf("// Edit here") + "// Edit here".length;
  await page.evaluate(() => {
    const seen: number[] = [];
    (window as unknown as { __checks: number[] }).__checks = seen;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntriesByName("schema-check")) seen.push(entry.duration);
    }).observe({ type: "measure" });
  });
  await receive(page, { type: "openDocument", epoch: 1, id: "Code.md", text: note, profile: "all", selection: { anchor: caret, head: caret } });
  await receive(page, { type: "runCommand", name: "focus" });
  // Review loads the grammar, and the list closes before typing so only the check reads the note.
  await receive(page, { type: "runCommand", name: "schema.review" });
  await expect(page.locator(".cm-outline-empty")).toHaveCount(1);
  await page.keyboard.press("Escape");
  const count = () => page.evaluate(() => (window as unknown as { __checks: number[] }).__checks.length);
  await expect.poll(count, { timeout: 10_000 }).toBeGreaterThan(0);
  for (let round = 0; round < 220; round += 1) {
    const before = await count();
    await page.keyboard.type("x");
    await expect.poll(count, { intervals: [50], timeout: 10_000 }).toBeGreaterThan(before);
  }
  const samples = await page.evaluate(() => (window as unknown as { __checks: number[] }).__checks);
  const warm = samples.slice(20);
  if (warm.length < 200) throw new Error(`only ${warm.length} checks ran`);
  record("code-sql-check", {
    metric: "Schema check, 2,000-line TypeScript block",
    value: Math.round(percentile(warm, 95) * 100) / 100,
    unit: "ms",
    stat: "p95",
    note: `median ${Math.round(percentile(warm, 50) * 100) / 100} ms, ${warm.length} checks`,
    detail: { first: samples[0] ?? -1, samples: warm.length, p50: percentile(warm, 50), max: Math.max(...warm) },
  });
});
