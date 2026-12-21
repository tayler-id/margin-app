import { test } from "node:test";
import assert from "node:assert/strict";
import { findProblems, swiftPackageProblems } from "./check-deps.mjs";

const now = Date.parse("2026-10-24T12:00:00Z");

function lockFor(versions) {
  const packages = { "": { name: "web" } };
  for (const [name, version] of Object.entries(versions)) packages[`node_modules/${name}`] = { version };
  return { lockfileVersion: 3, packages };
}

test("passes exact pins whose versions are all at least 14 days old", () => {
  const problems = findProblems({
    pkg: { devDependencies: { vite: "8.3.4" } },
    lock: lockFor({ vite: "8.3.4", rollup: "4.0.0" }),
    published: { "vite@8.3.4": "2026-10-08T12:07:04Z", "rollup@4.0.0": "2025-01-01T00:00:00Z" },
    now,
  });
  assert.deepEqual(problems, []);
});

test("flags a range instead of an exact pin", () => {
  const problems = findProblems({
    pkg: { dependencies: { vite: "^8.3.4" } },
    lock: lockFor({ vite: "8.3.4" }),
    published: { "vite@8.3.4": "2026-10-08T12:07:04Z" },
    now,
  });
  assert.deepEqual(problems, ["vite: ^8.3.4 is not an exact version pin"]);
});

test("flags a direct or transitive version published fewer than 14 days ago", () => {
  const problems = findProblems({
    pkg: { devDependencies: { vite: "8.3.5" } },
    lock: lockFor({ vite: "8.3.5", "vite/node_modules/inner": "1.0.0" }),
    published: { "vite@8.3.5": "2026-10-21T06:38:54Z", "inner@1.0.0": "2026-10-11T00:00:00Z" },
    now,
  });
  assert.deepEqual(problems, [
    "vite@8.3.5 was published 2026-10-21, 3 days before today; the minimum is 14",
    "inner@1.0.0 was published 2026-10-11, 13 days before today; the minimum is 14",
  ]);
});

test("flags a pin the lockfile does not match", () => {
  const problems = findProblems({
    pkg: { devDependencies: { vite: "8.3.4" } },
    lock: lockFor({ vite: "8.3.3" }),
    published: { "vite@8.3.4": "2026-10-08T12:07:04Z", "vite@8.3.3": "2026-09-01T00:00:00Z" },
    now,
  });
  assert.deepEqual(problems, ["vite: package.json pins 8.3.4 but package-lock.json has 8.3.3"]);
});

test("flags a version with no recorded publish time instead of passing it", () => {
  const problems = findProblems({
    pkg: { devDependencies: { vite: "8.3.4" } },
    lock: lockFor({ vite: "8.3.4" }),
    published: {},
    now,
  });
  assert.deepEqual(problems, ["vite@8.3.4 has no recorded publish time; run node tools/check-deps.mjs --refresh"]);
});

const yml = (pin) => `name: Margin\npackages:\n  KeyboardShortcuts:\n    url: https://github.com/sindresorhus/KeyboardShortcuts\n    ${pin}\ntargets:\n  Margin:\n    type: application\n`;
const recorded = { KeyboardShortcuts: { url: "https://github.com/sindresorhus/KeyboardShortcuts", version: "3.1.0", published: "2026-09-11T23:42:00Z" } };

test("passes a Swift package pinned to the exact version recorded with a publish date at least 14 days old", () => {
  assert.deepEqual(swiftPackageProblems({ yml: yml("exactVersion: 3.1.0"), recorded, now }), []);
});

test("flags a Swift package pinned by range or branch, or to a version other than the recorded one", () => {
  assert.deepEqual(swiftPackageProblems({ yml: yml("from: 3.0.0"), recorded, now }), ["KeyboardShortcuts: project.yml pins no exactVersion"]);
  assert.deepEqual(swiftPackageProblems({ yml: yml("branch: main"), recorded, now }), ["KeyboardShortcuts: project.yml pins no exactVersion"]);
  assert.deepEqual(swiftPackageProblems({ yml: yml("exactVersion: 3.0.1"), recorded, now }), ["KeyboardShortcuts: project.yml pins 3.0.1 but swift-packages.json records 3.1.0"]);
});

test("flags a Swift package with no record, or one published fewer than 14 days ago", () => {
  assert.deepEqual(swiftPackageProblems({ yml: yml("exactVersion: 3.1.0"), recorded: {}, now }), ["KeyboardShortcuts: swift-packages.json has no record of it"]);
  const fresh = { KeyboardShortcuts: { ...recorded.KeyboardShortcuts, published: "2026-10-20T00:00:00Z" } };
  assert.deepEqual(swiftPackageProblems({ yml: yml("exactVersion: 3.1.0"), recorded: fresh, now }), ["KeyboardShortcuts@3.1.0 was published 2026-10-20, 4 days before today; the minimum is 14"]);
});
