import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "e2e.sh");

function resolve(only, testsDir) {
  const env = { ...process.env, ONLY: only, MARGIN_GIT_SHA: "test" };
  if (testsDir) env.E2E_TESTS_DIR = testsDir;
  return spawnSync(script, ["--resolve"], { env, encoding: "utf8" });
}

test("ONLY resolves to the one class that defines the test", () => {
  const result = resolve("testStatusItemTogglesPanel");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "-only-testing:AppUITests/PanelUITests/testStatusItemTogglesPanel\n");
});

test("ONLY that names no test is refused", () => {
  const result = resolve("testThatDoesNotExist");
  assert.equal(result.status, 2);
  assert.equal(result.stderr, "e2e: no test named testThatDoesNotExist\n");
});

test("ONLY is matched as text, not as a pattern", () => {
  const result = resolve("test.*Panel");
  assert.equal(result.status, 2);
  assert.equal(result.stderr, "e2e: no test named test.*Panel\n");
});

test("ONLY that two classes define is refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "margin-e2e-"));
  writeFileSync(join(dir, "AUITests.swift"), "func testTwice() {}\n");
  writeFileSync(join(dir, "BUITests.swift"), "func testTwice() {}\n");
  const result = resolve("testTwice", dir);
  assert.equal(result.status, 2);
  assert.equal(result.stderr, "e2e: testTwice is defined in 2 files\n");
});

test("a run refuses to start under a security prompt, before it builds or quits anything", () => {
  const dir = mkdtempSync(join(tmpdir(), "margin-prompt-"));
  const check = join(dir, "check");
  writeFileSync(check, "#!/bin/sh\necho 'Automic Vault'\nexit 0\n", { mode: 0o755 });
  const env = { ...process.env, ONLY: "testStatusItemTogglesPanel", MARGIN_GIT_SHA: "test", E2E_PROMPT_CHECK: check };
  const result = spawnSync(script, [], { env, encoding: "utf8" });
  assert.equal(result.status, 3);
  assert.equal(result.stderr, "e2e: Automic Vault is on screen, so nothing that drives the keyboard runs\n");
});
