// A build whose version is below the newest release in the feed gets offered that release by
// Sparkle, so `make install` from main would offer to replace itself with an older build.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

export function compareVersions(a, b) {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }
  return 0;
}

function projectVersions() {
  const yml = readFileSync("project.yml", "utf8");
  const marketing = /^\s+MARKETING_VERSION: "([^"]+)"$/m.exec(yml);
  const build = /^\s+CURRENT_PROJECT_VERSION: (.+)$/m.exec(yml);
  if (!marketing || !build) throw new Error("project.yml has no MARKETING_VERSION or CURRENT_PROJECT_VERSION");
  return { marketing: marketing[1], build: build[1] };
}

function feedVersions() {
  const feed = readFileSync("packaging/appcast.xml", "utf8");
  const versions = [...feed.matchAll(/<sparkle:version>([^<]+)<\/sparkle:version>/g)].map((m) => m[1]);
  if (versions.length === 0) throw new Error("packaging/appcast.xml offers no version");
  return versions;
}

test("versions compare by number, part by part", () => {
  assert.equal(compareVersions("0.1.10", "0.1.9"), 1);
  assert.equal(compareVersions("0.1.6", "0.1.6"), 0);
  assert.equal(compareVersions("0.1", "0.1.0"), 0);
  assert.equal(compareVersions("0.1.0", "0.1.6"), -1);
});

test("the project's version is never below the newest release in the feed", () => {
  const { marketing } = projectVersions();
  const newest = feedVersions().reduce((a, b) => (compareVersions(a, b) >= 0 ? a : b));
  assert.ok(compareVersions(marketing, newest) >= 0, `project.yml says ${marketing}, the feed offers ${newest}`);
});

test("the build number Sparkle compares is the version", () => {
  assert.equal(projectVersions().build, "$(MARKETING_VERSION)");
});
