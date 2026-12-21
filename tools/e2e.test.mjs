import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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
  const result = resolve("testStatusItemOpensTheWindowAndLeavesItOpen");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "-only-testing:AppUITests/PanelUITests/testStatusItemOpensTheWindowAndLeavesItOpen\n");
});

test("ONLY that names a test class runs every test in it", () => {
  const result = resolve("SettingsUITests");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "-only-testing:AppUITests/SettingsUITests\n");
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
  const env = { ...process.env, ONLY: "testStatusItemOpensTheWindowAndLeavesItOpen", MARGIN_GIT_SHA: "test", E2E_PROMPT_CHECK: check };
  const result = spawnSync(script, [], { env, encoding: "utf8" });
  assert.equal(result.status, 3);
  assert.equal(result.stderr, "e2e: Automic Vault is on screen, so nothing that drives the keyboard runs\n");
});

/** Whether a process is still there to be signalled. */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test("a stopped run quits the Margin it built, and no other Margin", async () => {
  // Two stand-ins named Margin, as pgrep sees them: one at the build's path and one elsewhere.
  const dir = mkdtempSync(join(tmpdir(), "margin-built-"));
  const built = join(dir, "build", "Margin");
  const other = join(dir, "other", "Margin");
  // A copy of /bin/sleep will not start outside /bin, so the stand-in is compiled here.
  writeFileSync(join(dir, "wait.c"), "#include <unistd.h>\nint main(void) { sleep(30); return 0; }\n");
  for (const path of [built, other]) {
    mkdirSync(dirname(path), { recursive: true });
    const made = spawnSync("/usr/bin/cc", ["-o", path, join(dir, "wait.c")], { encoding: "utf8" });
    assert.equal(made.status, 0, made.stderr);
  }
  const mine = spawn(built, ["30"], { stdio: "ignore" });
  const theirs = spawn(other, ["30"], { stdio: "ignore" });
  try {
    await new Promise((done) => setTimeout(done, 300));
    assert.equal(alive(mine.pid), true, "the stand-in for the build started");
    assert.equal(alive(theirs.pid), true, "the stand-in for another Margin started");
    const helper = join(dirname(script), "installed-margin.sh");
    const result = spawnSync("/bin/bash", ["-c", `source "${helper}" && quit_built_margin`], { env: { ...process.env, E2E_BUILT_MARGIN: built }, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    await new Promise((done) => setTimeout(done, 500));
    assert.equal(alive(mine.pid), false, "the build's Margin was quit");
    assert.equal(alive(theirs.pid), true, "a Margin at another path was left running");
  } finally {
    mine.kill();
    theirs.kill();
  }
});
