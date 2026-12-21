import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateCorpus } from "./corpus.mjs";

function digest(dir, paths) {
  const hash = createHash("sha256");
  for (const path of [...paths].sort()) hash.update(`${path}\0${readFileSync(join(dir, path))}\0${statSync(join(dir, path)).mtimeMs}\0`);
  return hash.digest("hex");
}

const fresh = () => mkdtempSync(join(tmpdir(), "margin-corpus-test-"));

test("the same seed writes the same files, bytes and modification times", () => {
  const a = fresh();
  const b = fresh();
  const first = generateCorpus({ dir: a, count: 60, bytes: 600_000, seed: 7 });
  const second = generateCorpus({ dir: b, count: 60, bytes: 600_000, seed: 7 });
  assert.deepEqual(first.paths, second.paths);
  assert.equal(digest(a, first.paths), digest(b, second.paths));
});

test("a different seed writes a different corpus", () => {
  const a = fresh();
  const b = fresh();
  const first = generateCorpus({ dir: a, count: 60, bytes: 600_000, seed: 7 });
  const second = generateCorpus({ dir: b, count: 60, bytes: 600_000, seed: 8 });
  assert.notEqual(digest(a, first.paths), digest(b, second.paths));
});

test("writes the asked number of notes, in folders and the root, within 5% of the asked size", () => {
  const dir = fresh();
  const { paths, totalBytes } = generateCorpus({ dir, count: 200, bytes: 2_000_000, seed: 1 });
  assert.equal(paths.length, 200);
  assert.equal(new Set(paths).size, 200);
  assert.ok(paths.some((p) => !p.includes("/")), "some notes sit in the root");
  assert.ok(paths.some((p) => p.split("/").length === 3), "some notes sit two folders deep");
  assert.ok(Math.abs(totalBytes - 2_000_000) / 2_000_000 < 0.05, `total ${totalBytes}`);
});

// M28.10: a base reads properties, so the corpus's YAML notes hold some, without moving any other byte.
test("YAML front matter holds properties a base reads", () => {
  const dir = fresh();
  const { paths } = generateCorpus({ dir, count: 200, bytes: 2_000_000, seed: 1 });
  const fronts = paths.map((p) => readFileSync(join(dir, p), "utf8")).filter((text) => text.startsWith("---\ntitle:"));
  assert.ok(fronts.length > 20, `${fronts.length} notes with YAML front matter`);
  for (const text of fronts) assert.match(text, /^---\ntitle: .+\ntags: \[.+\]\nstatus: (draft|doing|done)\npriority: [1-5]\ndue: 2026-\d\d-\d\d\n---\n/);
});

test("mixes every flavor the renderer supports", () => {
  const dir = fresh();
  const { paths } = generateCorpus({ dir, count: 200, bytes: 2_000_000, seed: 1 });
  const all = paths.map((p) => readFileSync(join(dir, p), "utf8")).join("\n");
  for (const marker of ["\n# ", "\n| ", "- [ ] ", "- [x] ", "```ts", "```mermaid", "$$", "[^1]", "---\ntitle:", "+++\n", "[[", "> [!NOTE]", "> [!tip]", "!!! note", "==", "^2^", "H~2~O", "{++", "%%", ":tada:", "#tag", "café", "日本"]) {
    assert.ok(all.includes(marker), `missing ${JSON.stringify(marker)}`);
  }
});
