import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface Result {
  /** The metric name exactly as docs/SPEC.md's budget table spells it. */
  metric: string;
  value: number;
  unit: "ms" | "s" | "%" | "MB";
  stat: string;
  /** A second reading shown next to the value in docs/perf.md. */
  note?: string;
  detail: Record<string, number>;
}

export function percentile(samples: number[], p: number): number {
  if (samples.length === 0) throw new Error("no samples");
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? Number.NaN;
}

export function record(file: string, result: Result): void {
  const dir = join(import.meta.dirname, "..", "..", "..", "build", "perf");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${file}.json`), `${JSON.stringify(result, null, 2)}\n`);
}
