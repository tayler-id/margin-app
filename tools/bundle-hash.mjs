// The hash of a built web bundle: SHA-256 over the lines `shasum -a 256` prints for every
// file, sorted by relative path, so the shell can recompute it without this code.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const hashFile = "bundle-hash.txt";

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

/** @param {string} dir */
export function hashDirectory(dir) {
  const paths = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .filter((path) => path !== hashFile)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return sha256(paths.map((path) => `${sha256(readFileSync(join(dir, path)))}  ${path}\n`).join(""));
}

/** @param {string} dir */
export function writeBundleHash(dir) {
  writeFileSync(join(dir, hashFile), `${hashDirectory(dir)}\n`);
}

if (process.argv[1] === new URL(import.meta.url).pathname) console.log(hashDirectory(process.argv[2]));
