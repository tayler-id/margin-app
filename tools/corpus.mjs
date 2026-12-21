#!/usr/bin/env node
// Writes the deterministic test corpus: by default 5,000 notes and about 50 MB with seed 1,
// mixing every Markdown flavor Margin renders, with modification times spread over 2025.
// Prints the folder it wrote. `node tools/corpus.mjs --count 200 --bytes 2000000 --seed 3 --out <dir>`.
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const vocabulary = (
  "margin note panel search write read plan list idea draft review ship folder file sync quiet focus garden river stone " +
  "groceries milk oat bread eggs coffee tea recipe budget invoice meeting agenda project roadmap sprint release bug fix " +
  "travel flight hotel museum book chapter quote poem letter journal weekend morning evening market harbor bridge lamp " +
  "café naïve résumé façade jalapeño über crème piñata"
).split(" ");

export function generateCorpus({ dir, count = 5000, bytes = 50 * 1024 * 1024, seed = 1 }) {
  const random = mulberry32(seed);
  const int = (n) => Math.floor(random() * n);
  const pick = (items) => items[int(items.length)];
  const word = () => pick(vocabulary);
  const words = (n) => Array.from({ length: n }, word).join(" ");
  const title = (n) => words(n).replace(/^./, (c) => c.toUpperCase());

  const top = Array.from({ length: 12 }, () => title(1 + int(2)));
  const nested = Array.from({ length: 18 }, () => `${pick(top)}/${title(1)}`);
  const blocks = [
    () => `## ${title(3)}`,
    () => `${words(40 + int(40))} **${word()}** and *${word()}* with \`${word()}\`, [a link](https://example.com/${word()}), [[${title(2)}]] and #tag${int(20)}.`,
    () => Array.from({ length: 3 + int(3) }, () => `- ${words(6)}`).join("\n"),
    () => Array.from({ length: 3 }, (_, i) => `- [${i % 2 ? "x" : " "}] ${words(5)}`).join("\n"),
    () => Array.from({ length: 3 }, (_, i) => `${i + 1}. ${words(7)}`).join("\n"),
    () => `| ${word()} | ${word()} | ${word()} |\n| --- | --- | --- |\n` + Array.from({ length: 3 }, () => `| ${word()} | ${int(1000)} | ${word()} |`).join("\n"),
    () => "```ts\n" + Array.from({ length: 4 }, () => `const ${word().replace(/\W/g, "x")} = "${words(3)}";`).join("\n") + "\n```",
    () => "```mermaid\ngraph TD\n  A[" + word() + "] --> B[" + word() + "]\n```",
    () => `Energy is $E = mc^2$ and the sum is\n\n$$\n\\sum_{i=1}^{${int(9) + 1}} i^2\n$$`,
    () => `${words(12)}[^1].\n\n[^1]: ${words(8)}`,
    () => `> [!NOTE]\n> ${words(14)}`,
    () => `> [!tip]- ${title(2)}\n> ${words(12)}`,
    () => `!!! note "${title(2)}"\n    ${words(12)}`,
    () => `Keep ==${word()}== in mind, x^2^ grows, H~2~O flows, {++${word()}++} and {--${word()}--} %%${words(3)}%% :tada:`,
    () => `> ${words(25)}`,
    () => `日本語のメモ ${words(10)} 東京 ${word()}`,
  ];

  const weights = Array.from({ length: count }, () => 0.3 + random() * 1.4);
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const used = new Set();
  const paths = [];
  let totalBytes = 0;
  for (let i = 0; i < count; i += 1) {
    const roll = random();
    const folder = roll < 0.2 ? "" : roll < 0.6 ? pick(top) : pick(nested);
    const base = title(1 + int(4));
    let path = folder ? `${folder}/${base}.md` : `${base}.md`;
    for (let n = 2; used.has(path.toLowerCase()); n += 1) path = folder ? `${folder}/${base} ${n}.md` : `${base} ${n}.md`;
    used.add(path.toLowerCase());

    const front = random();
    const parts = [];
    // A base's properties come from the note's number, not the seeded stream, and leave the size
    // count alone, so every other byte of the corpus stays as it was before M28.10 added them.
    let properties = "";
    if (front < 0.25) {
      properties = `\nstatus: ${["draft", "doing", "done"][i % 3]}\npriority: ${1 + (i % 5)}\ndue: 2026-${String(1 + (i % 12)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`;
      parts.push(`---\ntitle: ${base}\ntags: [${word()}, ${word()}]${properties}\n---`);
    } else if (front < 0.35) parts.push(`+++\ntitle = "${base}"\n+++`);
    parts.push(`# ${base}`);
    const target = Math.round((bytes * weights[i]) / weightSum);
    let size = parts.join("\n\n").length - properties.length;
    while (size < target) {
      const block = pick(blocks)();
      parts.push(block);
      size += Buffer.byteLength(block) + 2;
    }
    const text = `${parts.join("\n\n")}\n`;
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    const modified = 1_735_689_600 + int(365 * 86_400);
    utimesSync(file, modified, modified);
    paths.push(path);
    totalBytes += Buffer.byteLength(text);
  }
  return { dir, paths, totalBytes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name, fallback) => {
    const at = process.argv.indexOf(`--${name}`);
    return at === -1 ? fallback : process.argv[at + 1];
  };
  const dir = arg("out", undefined) ?? mkdtempSync(join(tmpdir(), "margin-corpus-"));
  mkdirSync(dir, { recursive: true });
  const { paths, totalBytes } = generateCorpus({ dir, count: Number(arg("count", 5000)), bytes: Number(arg("bytes", 50 * 1024 * 1024)), seed: Number(arg("seed", 1)) });
  console.error(`corpus: ${paths.length} notes, ${totalBytes} bytes`);
  console.log(dir);
}
