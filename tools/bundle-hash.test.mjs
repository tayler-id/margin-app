import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hashDirectory, writeBundleHash } from "./bundle-hash.mjs";

// Expected value from: find . -type f ! -name 'bundle-hash.*' | sed 's|^\./||' | LC_ALL=C sort | xargs shasum -a 256 | shasum -a 256
const expected = "8698797b31c32ef168932f39a785ad73f3d4f5fad700b2b58379119d66667839";

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "margin-bundle-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<p>hi</p>\n");
  writeFileSync(join(dir, "assets", "main.js"), "console.log(1)\n");
  return dir;
}

test("hashes every file the way shasum -a 256 lists them, sorted by path", () => {
  assert.equal(hashDirectory(fixture()), expected);
});

test("ignores existing bundle-hash.txt and bundle-hash.js files", () => {
  const dir = fixture();
  writeFileSync(join(dir, "bundle-hash.txt"), "stale\n");
  writeFileSync(join(dir, "bundle-hash.js"), "stale\n");
  assert.equal(hashDirectory(dir), expected);
});

test("changes when one byte of one file changes", () => {
  const dir = fixture();
  writeFileSync(join(dir, "assets", "main.js"), "console.log(2)\n");
  assert.notEqual(hashDirectory(dir), expected);
  assert.match(hashDirectory(dir), /^[0-9a-f]{64}$/);
});

test("writeBundleHash writes the hash to bundle-hash.txt and to a script the page can read", () => {
  const dir = fixture();
  writeBundleHash(dir);
  assert.equal(readFileSync(join(dir, "bundle-hash.txt"), "utf8"), `${expected}\n`);
  assert.equal(readFileSync(join(dir, "bundle-hash.js"), "utf8"), `window.__MARGIN_BUNDLE_HASH__ = "${expected}";\n`);
});
