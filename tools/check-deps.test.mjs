import { test } from "node:test";
import assert from "node:assert/strict";
import { findProblems } from "./check-deps.mjs";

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
