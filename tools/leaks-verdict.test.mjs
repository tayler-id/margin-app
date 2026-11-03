import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { roots, verdict } from "./leaks-verdict.mjs";

const system = (address) => [
  `      96 (4.69K) ROOT CYCLE: <NSXPCConnection ${address}> [160]  Protocol: LNDaemonApplicationInterface  Connection: "com.apple.linkd.autoShortcut" [no process]`,
  `         6 (752 bytes) _connection --> ROOT CYCLE: <xpc_connection_t 0xb79839400> [320]  "com.apple.linkd.autoShortcut" [no process]`,
  `            1 (48 bytes) ROOT CYCLE: <__NSMallocBlock__ 0xb78a03120> [48]  Foundation  __51-[NSXPCConnection initWithMachServiceName:options:]_block_invoke  0x18f0a97f4`,
].join("\n");

const report = (lines, total = lines.reduce((sum, line) => sum + Number(line.trim().split(" ")[0]), 0)) =>
  [
    "Process:         Margin [46933]",
    "leaks Report Version: 4.0",
    "Process 46933: 119754 nodes malloced for 15934 KB",
    `Process 46933: ${total} leaks for ${total * 50} total leaked bytes.`,
    "",
    `    ${total} (14.1K) << TOTAL >>`,
    "",
    ...lines,
  ].join("\n");

const idle = report([system("0x1"), system("0x2"), system("0x3")]);

test("reads each top-level root with its count and leaves nested cycles inside their root", () => {
  assert.deepEqual(
    roots(idle).map(({ count, system }) => ({ count, system })),
    [{ count: 96, system: true }, { count: 96, system: true }, { count: 96, system: true }],
  );
});

test("passes a soak whose only leaks are the system connections an idle launch also leaks", () => {
  assert.deepEqual(verdict(report([system("0xa"), system("0xb"), system("0xc")]), idle), {
    pass: true, total: 288, system: 3, idleSystem: 3, others: [],
  });
});

test("passes a report with no leaks at all", () => {
  assert.equal(verdict("Process 7: 1000 nodes malloced for 90 KB\nProcess 7: 0 leaks for 0 total leaked bytes.\n", idle).pass, true);
});

test("fails on any other leak, naming it", () => {
  const leak = "      1 (64 bytes) ROOT LEAK: <Margin.NoteRowView 0x9> [64]";
  const result = verdict(report([system("0xa"), leak]), idle);
  assert.equal(result.pass, false);
  assert.deepEqual(result.others, [leak.trim()]);
});

test("fails when the soak leaks more system connections than an idle launch", () => {
  const result = verdict(report([system("0xa"), system("0xb"), system("0xc"), system("0xd")]), idle);
  assert.deepEqual({ pass: result.pass, system: result.system, idleSystem: result.idleSystem }, { pass: false, system: 4, idleSystem: 3 });
});

test("throws when the roots do not add up to the total, so an unread leak never passes", () => {
  assert.throws(() => verdict(report([system("0xa")], 97), idle), /roots add up to 96 of 97 leaks/);
  assert.throws(() => verdict("leaks: process not found\n", idle), /no leak total/);
});

test("the command prints the verdict and exits 0 only on a pass", () => {
  const folder = mkdtempSync(join(tmpdir(), "leaks-verdict-"));
  try {
    const script = join(dirname(fileURLToPath(import.meta.url)), "leaks-verdict.mjs");
    writeFileSync(join(folder, "idle.txt"), idle);
    writeFileSync(join(folder, "clean.txt"), report([system("0xa"), system("0xb"), system("0xc")]));
    writeFileSync(join(folder, "leaky.txt"), report([system("0xa"), "      1 (64 bytes) ROOT LEAK: 0x9 [64]"]));
    const clean = spawnSync(process.execPath, [script, join(folder, "clean.txt"), join(folder, "idle.txt")], { encoding: "utf8" });
    assert.equal(clean.status, 0);
    assert.equal(clean.stdout, "leaks verdict: 288 leaks, all in 3 LinkServices connections (an idle launch has 3), 0 others\n");
    const leaky = spawnSync(process.execPath, [script, join(folder, "leaky.txt"), join(folder, "idle.txt")], { encoding: "utf8" });
    assert.equal(leaky.status, 1);
    assert.match(leaky.stdout, /1 other: 1 \(64 bytes\) ROOT LEAK: 0x9 \[64\]/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
