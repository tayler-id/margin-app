// M40.F9: make archive builds the one build that says it is released, so only its title bar leaves
// out "(not released)", and it refuses before building when the tree, the feed or the changelog
// says the release is not ready. A test cannot sign with Developer ID or run xcodebuild archive,
// so a script stands in for each.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const tools = dirname(fileURLToPath(import.meta.url));

const key = (name, value) => (value === undefined ? "" : `<key>${name}</key><string>${value}</string>\n`);
const plist = ({ version = "1.2.3", released, sha }) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleShortVersionString</key><string>${version}</string>
${key("MarginReleased", released)}${key("MarginGitSHA", sha)}</dict></plist>
`;

function app(keys) {
  const root = join(mkdtempSync(join(tmpdir(), "margin-released-app-")), "Margin.app");
  mkdirSync(join(root, "Contents"), { recursive: true });
  writeFileSync(join(root, "Contents/Info.plist"), plist(keys));
  return root;
}

const releasedCheck = (target) => spawnSync(join(tools, "released-check.sh"), [target], { encoding: "utf8" });

test("a build made as a release passes the released check, which says what it is", () => {
  const target = app({ released: "YES", sha: "abc1234" });
  const result = releasedCheck(target);
  assert.equal(result.stderr, "");
  assert.equal(result.status, 0);
  assert.equal(result.stdout, `released-check: ${target} is Margin 1.2.3 from abc1234, built as a release\n`);
});

test("a build whose title bar would say (not released) fails the released check", () => {
  for (const [released, said] of [["NO", "NO"], [undefined, "nothing"]]) {
    const target = app({ released, sha: "abc1234" });
    const result = releasedCheck(target);
    assert.equal(result.status, 1);
    assert.equal(result.stderr, `released-check: ${target} says MarginReleased ${said}, so its title bar reads Version 1.2.3 (not released). Build a release with make archive\n`);
  }
});

test("a build from a tree with changes, or one that names no commit, fails the released check", () => {
  for (const [sha, said] of [["abc1234-dirty", "abc1234-dirty"], ["unknown", "unknown"], [undefined, "nothing"]]) {
    const target = app({ released: "YES", sha });
    const result = releasedCheck(target);
    assert.equal(result.status, 1);
    assert.equal(result.stderr, `released-check: ${target} names the commit ${said}, not one commit\n`);
  }
});

// Stands in for xcodebuild archive, and leaves an app whose Info.plist holds `keys`.
function build(keys) {
  const file = join(mkdtempSync(join(tmpdir(), "margin-archive-build-")), "build");
  const body = keys === null ? "exit 65" : `mkdir -p "$1/Products/Applications/Margin.app/Contents"\ncat > "$1/Products/Applications/Margin.app/Contents/Info.plist" <<'PLIST'\n${plist(keys)}PLIST`;
  writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return file;
}

function archive({ sha = "abc1234", version = "1.2.3", feed = ["1.2.2"], heading = "## 1.2.3, 2026-12-01", keys = { released: "YES", sha: "abc1234" }, check = "exit 0" } = {}) {
  const place = mkdtempSync(join(tmpdir(), "margin-archive-"));
  const out = join(place, "out");
  writeFileSync(join(place, "project.yml"), `settings:\n  base:\n    MARKETING_VERSION: "${version}"\n`);
  writeFileSync(join(place, "appcast.xml"), feed.map((offered) => `<sparkle:version>${offered}</sparkle:version>\n`).join(""));
  writeFileSync(join(place, "CHANGELOG.md"), `# What's new\n\n${heading}\n\n- One.\n\n## 1.2.2, 2026-11-21\n\n- Two.\n`);
  writeFileSync(join(place, "check"), `#!/bin/sh\n${check}\n`, { mode: 0o755 });
  const env = { ...process.env, OUT: out, PROJECT: join(place, "project.yml"), FEED: join(place, "appcast.xml"), CHANGELOG: join(place, "CHANGELOG.md"), ARCHIVE_SHA: sha, ARCHIVE_BUILD: build(keys), ARCHIVE_CHECK: join(place, "check") };
  const result = spawnSync(join(tools, "archive.sh"), [], { env, encoding: "utf8" });
  return { ...result, place, out, left: existsSync(out) ? readdirSync(out).sort() : null };
}

test("the archive is named for the version and holds the build made as a release", () => {
  const made = archive();
  assert.equal(made.status, 0, made.stderr);
  assert.deepEqual(made.left, ["Margin-1.2.3.xcarchive", "archive-1.2.3.log"]);
  assert.equal(made.stdout.split("\n").at(-2), `archive: ${made.out}/Margin-1.2.3.xcarchive holds Margin 1.2.3 from abc1234. Open it in Xcode, then Distribute App and Direct Distribution`);
});

test("a tree that differs from HEAD is refused before anything is built", () => {
  const made = archive({ sha: "abc1234-dirty" });
  assert.equal(made.status, 1);
  assert.equal(made.stderr, "archive: the tree is at abc1234-dirty, and a release is built from one commit with nothing changed. Commit first\n");
  assert.equal(made.left, null);
});

test("a version the feed already offers is refused before anything is built", () => {
  const made = archive({ feed: ["1.2.3", "1.2.2"] });
  assert.equal(made.status, 1);
  assert.equal(made.stderr, `archive: the feed already offers 1.2.3. Raise MARKETING_VERSION in ${made.place}/project.yml first\n`);
  assert.equal(made.left, null);
});

test("a changelog that says not published yet, or has no section, is refused before anything is built", () => {
  for (const heading of ["## 1.2.3, not published yet", "## 1.2.30, 2026-12-01", "## 1x2x3, 2026-12-01"]) {
    const made = archive({ heading });
    assert.equal(made.status, 1, heading);
    assert.equal(made.stderr, `archive: ${made.place}/CHANGELOG.md does not head 1.2.3 with the day it is published\n`);
    assert.equal(made.left, null);
  }
});

test("an archive whose app is not a released build is taken away", () => {
  const made = archive({ keys: { released: "NO", sha: "abc1234" } });
  const target = `${made.out}/Margin-1.2.3.xcarchive/Products/Applications/Margin.app`;
  assert.equal(made.status, 1);
  assert.equal(made.stderr, `released-check: ${target} says MarginReleased NO, so its title bar reads Version 1.2.3 (not released). Build a release with make archive\narchive: ${target} is not a released build\n`);
  assert.deepEqual(made.left, ["archive-1.2.3.log"]);
});

test("an archive the signing check refuses, or built from another commit or version, is taken away", () => {
  const refused = archive({ check: "exit 1" });
  assert.equal(refused.status, 1);
  assert.equal(refused.stderr, `archive: the check refused ${refused.out}/Margin-1.2.3.xcarchive/Products/Applications/Margin.app\n`);
  assert.deepEqual(refused.left, ["archive-1.2.3.log"]);

  const other = archive({ keys: { released: "YES", sha: "def5678" } });
  assert.equal(other.status, 1);
  assert.equal(other.stderr, `archive: ${other.out}/Margin-1.2.3.xcarchive/Products/Applications/Margin.app names the commit def5678, and the tree is at abc1234\n`);
  assert.deepEqual(other.left, ["archive-1.2.3.log"]);

  const older = archive({ keys: { version: "1.2.2", released: "YES", sha: "abc1234" } });
  assert.equal(older.status, 1);
  assert.equal(older.stderr, `archive: ${older.out}/Margin-1.2.3.xcarchive/Products/Applications/Margin.app is 1.2.2, and ${older.place}/project.yml says 1.2.3\n`);
  assert.deepEqual(older.left, ["archive-1.2.3.log"]);
});

test("a build that fails leaves no archive and names its log", () => {
  const made = archive({ keys: null });
  assert.equal(made.status, 1);
  assert.equal(made.stderr, `archive: the build exited 65, see ${made.out}/archive-1.2.3.log\n`);
  assert.deepEqual(made.left, ["archive-1.2.3.log"]);
});
