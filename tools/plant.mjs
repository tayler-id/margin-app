#!/usr/bin/env node
// Plants one deliberate break, runs a check that must go red, and restores the file byte for
// byte. build/plant.json holds the original bytes until the restore, so a plant whose process
// dies is found by --check-clean (run from make check) and undone by --restore.
import { readFileSync, writeFileSync, writeSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";

const marker = join("build", "plant.json");
const usage = `usage: node tools/plant.mjs --file <path> --find <text> --replace <text> --label <name> [--show <regex>] -- <check command...>
       node tools/plant.mjs --check-clean
       node tools/plant.mjs --restore
`;

const out = (text) => writeSync(1, text);
function fail(message, code = 2) {
  writeSync(2, message);
  process.exit(code);
}

const readMarker = () => (existsSync(marker) ? JSON.parse(readFileSync(marker, "utf8")) : null);
const neverRestored = (m) => `a plant in ${m.file} was never restored (${m.label}). Run: node tools/plant.mjs --restore\n`;

function restore(m) {
  const original = Buffer.from(m.original, "base64");
  writeFileSync(m.file, original);
  if (!readFileSync(m.file).equals(original)) fail(`${m.file} did not read back byte for byte after the restore\n`, 3);
  rmSync(marker);
  out(`restored ${m.file}\n`);
}

function occurrences(haystack, needle) {
  const found = [];
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) found.push(at);
  return found;
}

function lines(buffer, start, end) {
  return buffer.subarray(start, end).toString("utf8").split("\n").map((line) => line.replace(/\r$/, ""));
}

const args = process.argv.slice(2);

if (args.length === 1 && args[0] === "--check-clean") {
  const m = readMarker();
  if (m) fail(neverRestored(m), 1);
  process.exit(0);
}

if (args.length === 1 && args[0] === "--restore") {
  const m = readMarker();
  if (!m) {
    out("nothing to restore\n");
    process.exit(0);
  }
  restore(m);
  process.exit(0);
}

const split = args.indexOf("--");
if (split < 0 || split === args.length - 1) fail(usage);
const options = {};
for (let i = 0; i < split; i += 2) {
  const key = args[i]?.replace(/^--/, "");
  if (!["file", "find", "replace", "label", "show"].includes(key) || args[i + 1] === undefined || i + 1 >= split) fail(usage);
  options[key] = args[i + 1];
}
if (!options.file || !options.find || options.replace === undefined || !options.label) fail(usage);
const command = args.slice(split + 1);

const pending = readMarker();
if (pending) fail(neverRestored(pending));

const original = readFileSync(options.file);
const find = Buffer.from(options.find);
const replace = Buffer.from(options.replace);
const at = occurrences(original, find);
if (at.length !== 1) fail(`--find must appear exactly once in ${options.file}; it appears ${at.length} times\n`);

const planted = Buffer.concat([original.subarray(0, at[0]), replace, original.subarray(at[0] + find.length)]);
const lineStart = original.lastIndexOf(0x0a, at[0] - 1) + 1;
const lineEnd = (buffer, from) => {
  const end = buffer.indexOf(0x0a, from);
  return end === -1 ? buffer.length : end;
};

mkdirSync(dirname(marker), { recursive: true });
writeFileSync(marker, JSON.stringify({ file: options.file, label: options.label, original: original.toString("base64") }));
writeFileSync(options.file, planted);

out(`## plant: ${options.label}\n`);
for (const line of lines(original, lineStart, lineEnd(original, at[0] + find.length))) out(`< ${line}\n`);
for (const line of lines(planted, lineStart, lineEnd(planted, at[0] + replace.length))) out(`> ${line}\n`);

let verdict = 3;
try {
  const run = spawnSync(command[0], command.slice(1), { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const output = (run.stdout ?? "") + (run.stderr ?? "");
  const show = options.show ? new RegExp(options.show) : null;
  for (const line of output.split("\n")) if (line && (!show || show.test(line))) out(`${line}\n`);
  if (run.error) out(`could not run the check: ${run.error.message}\n`);
  else if (run.signal) out(`check was killed by ${run.signal}, which is not a verdict\n`);
  else if (run.status === 0) {
    out("NOT CAUGHT: check exited 0 with the plant in place\n");
    verdict = 1;
  } else {
    out(`red as expected: check exited ${run.status}\n`);
    verdict = 0;
  }
} finally {
  restore(readMarker());
}
process.exit(verdict);
