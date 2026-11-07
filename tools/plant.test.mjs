import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "plant.mjs");
const original = "let guarded = true\r\nif guarded { refuse() }\r\né\n";

const made = [];
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "margin-plant-"));
  made.push(dir);
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src/Guard.swift"), original);
  return dir;
}

function plant(dir, args) {
  return spawnSync("node", [script, ...args], { cwd: dir, encoding: "utf8" });
}

const breakGuard = ["--file", "src/Guard.swift", "--find", "if guarded", "--replace", "if false", "--label", "guard off"];

test("a check that goes red under the plant exits 0 and the file comes back byte for byte", () => {
  const dir = workspace();
  const result = plant(dir, [...breakGuard, "--", "sh", "-c", "grep -q 'if false' src/Guard.swift && echo 'XCTAssertEqual failed' && exit 1"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^## plant: guard off\n< if guarded \{ refuse\(\) \}\n> if false \{ refuse\(\) \}\n/);
  assert.match(result.stdout, /XCTAssertEqual failed/);
  assert.match(result.stdout, /red as expected: check exited 1\nrestored src\/Guard.swift\n$/);
  assert.equal(readFileSync(join(dir, "src/Guard.swift"), "latin1"), Buffer.from(original).toString("latin1"));
  assert.equal(existsSync(join(dir, "build/plant.json")), false);
});

test("a check that stays green under the plant exits 1, because the plant was not caught", () => {
  const dir = workspace();
  const result = plant(dir, [...breakGuard, "--", "true"]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /NOT CAUGHT: check exited 0 with the plant in place\nrestored src\/Guard.swift\n$/);
  assert.equal(readFileSync(join(dir, "src/Guard.swift"), "utf8"), original);
});

test("refuses a find string that is missing or appears more than once, and writes nothing", () => {
  for (const find of ["if absent", "guarded"]) {
    const dir = workspace();
    const result = plant(dir, ["--file", "src/Guard.swift", "--find", find, "--replace", "x", "--label", "bad", "--", "false"]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /must appear exactly once in src\/Guard.swift/);
    assert.equal(readFileSync(join(dir, "src/Guard.swift"), "utf8"), original);
    assert.equal(existsSync(join(dir, "build/plant.json")), false);
  }
});

test("a plant whose process is killed leaves a marker; check-clean fails and restore puts the file back", () => {
  const dir = workspace();
  const killed = plant(dir, [...breakGuard, "--", "sh", "-c", "kill -9 $PPID"]);
  assert.equal(killed.signal, "SIGKILL");
  assert.match(readFileSync(join(dir, "src/Guard.swift"), "utf8"), /if false/);

  const check = plant(dir, ["--check-clean"]);
  assert.equal(check.status, 1);
  assert.equal(check.stderr, "a plant in src/Guard.swift was never restored (guard off). Run: node tools/plant.mjs --restore\n");

  const blocked = plant(dir, [...breakGuard, "--", "false"]);
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /was never restored/);

  const restore = plant(dir, ["--restore"]);
  assert.equal(restore.status, 0, restore.stderr);
  assert.equal(readFileSync(join(dir, "src/Guard.swift"), "utf8"), original);
  assert.equal(plant(dir, ["--check-clean"]).status, 0);
});
