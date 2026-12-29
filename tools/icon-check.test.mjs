import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const tools = dirname(fileURLToPath(import.meta.url));

function app({ keys = { CFBundleIconFile: "AppIcon", CFBundleIconName: "AppIcon" }, files = ["AppIcon.icns", "Assets.car"], bytes = "icon" } = {}) {
  const root = join(mkdtempSync(join(tmpdir(), "margin-icon-check-")), "Margin.app");
  mkdirSync(join(root, "Contents/Resources"), { recursive: true });
  const rows = Object.entries(keys).map(([key, value]) => `<key>${key}</key><string>${value}</string>`).join("\n");
  writeFileSync(join(root, "Contents/Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>\n${rows}\n</dict></plist>\n`);
  for (const file of files) writeFileSync(join(root, "Contents/Resources", file), bytes);
  return root;
}

const check = (target) => spawnSync(join(tools, "icon-check.sh"), [target], { encoding: "utf8" });

test("an app with its icon passes", () => {
  const target = app();
  const result = check(target);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, `icon-check: ${target} has its icon, AppIcon\n`);
});

test("an app that names no icon is refused, as 0.1.11 would have been", () => {
  const target = app({ keys: {}, files: [] });
  const result = check(target);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, `icon-check: ${target} has no CFBundleIconFile, so the Dock and Finder draw macOS's blank icon\n`);
});

test("an app that names an icon it does not hold is refused", () => {
  for (const [files, missing] of [[["Assets.car"], "AppIcon.icns"], [["AppIcon.icns"], "Assets.car"]]) {
    const target = app({ files });
    const result = check(target);
    assert.equal(result.status, 1);
    assert.equal(result.stderr, `icon-check: ${target} holds no ${missing}\n`);
  }
});

test("an empty icon file is refused", () => {
  const target = app({ bytes: "" });
  const result = check(target);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, `icon-check: ${target} holds no AppIcon.icns\n`);
});

test("the release check runs the icon check on the app it was given", () => {
  assert.match(readFileSync(join(tools, "release-check.sh"), "utf8"), /^tools\/icon-check\.sh "\$app" \|\| exit 1$/m);
});
