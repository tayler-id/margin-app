import { expect, test } from "@playwright/test";
import { openEditorPage, receive } from "../editor-page";
import { percentile, record } from "./results";

const tables = 300;

/** A table with the shape of a real one, a foreign key to the one before it, and an index. */
function table(at: number): string {
  return `CREATE TABLE table_${at} (
  id bigint PRIMARY KEY,
  name text NOT NULL,
  owner_id bigint NOT NULL REFERENCES table_${Math.max(0, at - 1)} (id) ON DELETE CASCADE,
  total numeric(10, 2) DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz,
  status text NOT NULL DEFAULT 'open',
  CONSTRAINT table_${at}_total CHECK (total >= 0)
);
CREATE INDEX table_${at}_owner ON table_${at} (owner_id);
`;
}

// The caret sits in a comment inside the block, so every keystroke changes what the parser reads and adds no finding.
const note = `# Schema\n\n\`\`\`sql\n-- Edit here\n${Array.from({ length: tables }, (_, at) => table(at)).join("\n")}\`\`\`\n`;

test("schema check on a 300-table note", async ({ page }) => {
  test.setTimeout(300_000);
  await openEditorPage(page);
  const caret = note.indexOf("-- Edit here") + "-- Edit here".length;
  await page.evaluate(() => {
    const seen: number[] = [];
    (window as unknown as { __checks: number[] }).__checks = seen;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntriesByName("schema-check")) seen.push(entry.duration);
    }).observe({ type: "measure" });
  });
  await receive(page, { type: "openDocument", epoch: 1, id: "Schema.md", text: note, profile: "all", selection: { anchor: caret, head: caret } });
  await receive(page, { type: "runCommand", name: "focus" });
  const count = () => page.evaluate(() => (window as unknown as { __checks: number[] }).__checks.length);
  await expect.poll(count, { timeout: 10_000 }).toBeGreaterThan(0);
  for (let round = 0; round < 220; round += 1) {
    const before = await count();
    await page.keyboard.type("x");
    await expect.poll(count, { intervals: [50], timeout: 10_000 }).toBeGreaterThan(before);
  }
  const samples = await page.evaluate(() => (window as unknown as { __checks: number[] }).__checks);
  // The first checks run before the JIT has this code, which a note open for a while is past.
  const warm = samples.slice(20);
  if (warm.length < 200) throw new Error(`only ${warm.length} checks ran`);
  record("schema-check", {
    metric: "Schema check, 300-table note",
    value: Math.round(percentile(warm, 95) * 100) / 100,
    unit: "ms",
    stat: "p95",
    note: `median ${Math.round(percentile(warm, 50) * 100) / 100} ms, ${warm.length} checks`,
    detail: { first: samples[0] ?? -1, samples: warm.length, p50: percentile(warm, 50), max: Math.max(...warm) },
  });
});
