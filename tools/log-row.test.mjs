import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "log-row.sh");
const header = "ts\tphase\tdecision\twhy\tevidence\tresult\n";

function tempTrail() {
  const path = join(mkdtempSync(join(tmpdir(), "margin-trail-")), "trail.tsv");
  writeFileSync(path, header);
  return path;
}

function run(trail, args) {
  return spawnSync(script, args, { env: { ...process.env, TRAIL: trail }, encoding: "utf8" });
}

test("appends one row with a UTC timestamp and the five fields", () => {
  const trail = tempTrail();
  const result = run(trail, ["build", "M0.1 Makefile added", "the loop needs make", "docs/evidence/M0.1.log", "pass"]);
  assert.equal(result.status, 0, result.stderr);
  const lines = readFileSync(trail, "utf8").split("\n");
  assert.equal(lines.length, 3);
  assert.equal(lines[2], "");
  const fields = lines[1].split("\t");
  assert.match(fields[0], /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.deepEqual(fields.slice(1), ["build", "M0.1 Makefile added", "the loop needs make", "docs/evidence/M0.1.log", "pass"]);
});

test("refuses a call without exactly five fields and leaves the file alone", () => {
  const trail = tempTrail();
  const result = run(trail, ["build", "decision", "why", "evidence"]);
  assert.equal(result.status, 2);
  assert.equal(result.stderr, "usage: tools/log-row.sh <phase> <decision> <why> <evidence> <result>\n");
  assert.equal(readFileSync(trail, "utf8"), header);
});

test("refuses a field holding a tab or a newline", () => {
  for (const bad of ["two\tcolumns", "two\nlines"]) {
    const trail = tempTrail();
    const result = run(trail, ["build", bad, "why", "evidence", "pass"]);
    assert.equal(result.status, 2, `accepted ${JSON.stringify(bad)}`);
    assert.equal(result.stderr, "log-row.sh: field 2 holds a tab or a newline\n");
    assert.equal(readFileSync(trail, "utf8"), header);
  }
});

test("refuses an empty field", () => {
  const trail = tempTrail();
  const result = run(trail, ["build", "", "why", "evidence", "pass"]);
  assert.equal(result.status, 2);
  assert.equal(result.stderr, "log-row.sh: field 2 is empty\n");
  assert.equal(readFileSync(trail, "utf8"), header);
});
