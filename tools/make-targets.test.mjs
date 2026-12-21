import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function documentedTargets() {
  const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
  const section = agents.split("## Commands")[1]?.split("\n## ")[0];
  if (!section) throw new Error("AGENTS.md has no Commands section");
  const targets = [...section.matchAll(/^\| `make ([a-z0-9-]+)[^`]*` \|/gm)].map((m) => m[1]);
  if (targets.length === 0) throw new Error("AGENTS.md Commands table lists no make targets");
  return targets;
}

test("make help lists every target in the AGENTS.md command table, and nothing else", () => {
  const result = spawnSync("make", ["--no-print-directory", "help"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const listed = result.stdout.split("\n").filter(Boolean).map((line) => line.trim().split(/\s+/)[0]);
  assert.deepEqual(listed.toSorted(), documentedTargets().toSorted());
});

test("make check refuses to start while a plant is still in a file", () => {
  const result = spawnSync("make", ["--no-print-directory", "-n", "check"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.split("\n")[0], "node tools/plant.mjs --check-clean");
});

test("make perf requires every listed metric, and the single-probe targets do not", () => {
  const reportLines = (target) => {
    const result = spawnSync("make", ["--no-print-directory", "-n", target], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.split("\n").filter((line) => line.includes("perf-report"));
  };
  assert.deepEqual(reportLines("perf"), ["node tools/perf-report.mjs --require-all"]);
  assert.deepEqual(reportLines("perf-search"), ["node tools/perf-report.mjs"]);
  assert.deepEqual(reportLines("perf-panel"), ["node tools/perf-report.mjs"]);
});
