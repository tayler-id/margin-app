// Compares the three options over the first 120 fixture rows: rows passed, bundle size, and the
// time to evaluate a 500-line note. Install mathjs@15.2.0 and decimal.js@10.6.0 with
// --ignore-scripts into a folder outside this repository, then run
// `node spikes/calc/compare.ts <that folder>`.
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { decimalJsKit } from "./decimaljs.ts";
import { makeEvaluator, type Shown } from "./evaluate.ts";
import { format } from "./format.ts";
import { bigDec, type Kit } from "./num.ts";
import { firstExamples, longNote } from "./rows.ts";
import { mathjsEvaluator } from "./viamathjs.ts";

const folder = process.argv[2];
if (folder === undefined) throw new Error("usage: node spikes/calc/compare.ts <folder holding mathjs and decimal.js>");
const here = dirname(fileURLToPath(import.meta.url));
const need = createRequire(join(folder, "package.json"));

interface Option {
  readonly name: string;
  run(lines: readonly string[]): string[];
}
function option<T>(name: string, kit: Kit<T>, evaluate: (lines: readonly string[]) => Shown<T>[]): Option {
  return { name, run: (lines) => evaluate(lines).map((shown) => format(kit, shown)) };
}

const decimalKit = decimalJsKit(need("decimal.js"));
// One mathjs instance for every run, so the timing counts evaluation and not setup.
const viaMathjs = mathjsEvaluator(need("mathjs"));
const options: Option[] = [
  option("Hand-written on a BigInt decimal", bigDec, (lines) => makeEvaluator(bigDec).evaluate(lines)),
  option("Hand-written on decimal.js 10.6.0", decimalKit, (lines) => makeEvaluator(decimalKit).evaluate(lines)),
  option("mathjs 15.2.0 behind a rewrite", bigDec, (lines) => viaMathjs.evaluate(lines)),
];

function rowsPassed(choice: Option): { passed: number; failed: string[] } {
  let passed = 0;
  const failed: string[] = [];
  for (const example of firstExamples()) {
    const got = choice.run(example.lines.map(([line]) => line));
    example.lines.forEach(([line, answer], i) => {
      if (got[i] === answer) passed += 1;
      else failed.push(`${line} | wanted ${answer || "(none)"}, got ${got[i] || "(none)"}`);
    });
  }
  return { passed, failed };
}

function timing(choice: Option): { median: number; p95: number } {
  const note = longNote();
  for (let i = 0; i < 5; i += 1) choice.run(note);
  const samples: number[] = [];
  for (let i = 0; i < 40; i += 1) {
    const start = performance.now();
    choice.run(note);
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  return { median: samples[Math.floor(samples.length / 2)] as number, p95: samples[Math.ceil(samples.length * 0.95) - 1] as number };
}

async function bundle(entry: string): Promise<{ minified: number; gzip: number }> {
  const web = createRequire(join(here, "..", "..", "web", "package.json"));
  const { build } = (await import(web.resolve("rolldown"))) as { build(options: object): Promise<{ output: { code?: string }[] }> };
  const result = await build({ input: entry, write: false, platform: "browser", output: { format: "esm", minify: true }, logLevel: "silent" });
  const code = result.output.map((chunk) => chunk.code ?? "").join("\n");
  return { minified: Buffer.byteLength(code), gzip: gzipSync(code).length };
}

const entries = [
  `import { makeEvaluator } from ${JSON.stringify(join(here, "evaluate.ts"))};
import { format } from ${JSON.stringify(join(here, "format.ts"))};
import { bigDec } from ${JSON.stringify(join(here, "num.ts"))};
export const run = (lines) => makeEvaluator(bigDec).evaluate(lines).map((shown) => format(bigDec, shown));`,
  `import Decimal from "decimal.js";
import { decimalJsKit } from ${JSON.stringify(join(here, "decimaljs.ts"))};
import { makeEvaluator } from ${JSON.stringify(join(here, "evaluate.ts"))};
import { format } from ${JSON.stringify(join(here, "format.ts"))};
const kit = decimalJsKit(Decimal);
export const run = (lines) => makeEvaluator(kit).evaluate(lines).map((shown) => format(kit, shown));`,
  `import * as mathjs from "mathjs";
import { mathjsEvaluator } from ${JSON.stringify(join(here, "viamathjs.ts"))};
import { format } from ${JSON.stringify(join(here, "format.ts"))};
import { bigDec } from ${JSON.stringify(join(here, "num.ts"))};
export const run = (lines) => mathjsEvaluator(mathjs).evaluate(lines).map((shown) => format(bigDec, shown));`,
];

const total = firstExamples().reduce((sum, example) => sum + example.lines.length, 0);
for (const [i, choice] of options.entries()) {
  const { passed, failed } = rowsPassed(choice);
  const { median, p95 } = timing(choice);
  const entry = join(folder, `entry-${i}.mjs`);
  writeFileSync(entry, entries[i] as string);
  const size = await bundle(entry);
  console.log(`\n${choice.name}`);
  console.log(`  rows passed ${passed} of ${total}`);
  console.log(`  500-line note ${median.toFixed(2)} ms median, ${p95.toFixed(2)} ms p95, over 40 runs`);
  console.log(`  bundle ${(size.minified / 1024).toFixed(1)} KB minified, ${(size.gzip / 1024).toFixed(1)} KB gzip`);
  for (const line of failed) console.log(`  fails: ${line}`);
}
