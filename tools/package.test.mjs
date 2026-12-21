import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "package.sh");

const plist = (version) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Margin</string>
<key>CFBundleIdentifier</key><string>com.example.margin-package-test</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
</dict></plist>
`;

// A small app signed ad hoc, holding a symlink inside its bundle, which zip -r would store as a copy.
function app(version = "1.2.3") {
  const root = join(mkdtempSync(join(tmpdir(), "margin-package-app-")), "Margin.app");
  mkdirSync(join(root, "Contents/MacOS"), { recursive: true });
  mkdirSync(join(root, "Contents/Resources/data"), { recursive: true });
  writeFileSync(join(root, "Contents/Info.plist"), plist(version));
  copyFileSync("/usr/bin/true", join(root, "Contents/MacOS/Margin"));
  writeFileSync(join(root, "Contents/Resources/data/words.txt"), "words\n");
  symlinkSync("data", join(root, "Contents/Resources/current"));
  const signed = spawnSync("codesign", ["--force", "--sign", "-", root], { encoding: "utf8" });
  assert.equal(signed.status, 0, signed.stderr);
  return root;
}

// The release check wants Developer ID, which a test cannot sign with, so codesign's own strict check stands in.
function check(body = 'exec codesign --verify --deep --strict "$1"') {
  const file = join(mkdtempSync(join(tmpdir(), "margin-package-check-")), "check");
  writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return file;
}

function pack(target, checkFile = check()) {
  const out = mkdtempSync(join(tmpdir(), "margin-package-out-"));
  const result = spawnSync(script, [target], { env: { ...process.env, OUT: out, PACKAGE_CHECK: checkFile }, encoding: "utf8" });
  return { ...result, out };
}

const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

test("the zip and its checksum are named for the app's version, and the checksum is the zip's", () => {
  const made = pack(app());
  assert.equal(made.status, 0, made.stderr);
  assert.deepEqual(readdirSync(made.out).sort(), ["Margin-1.2.3.zip", "Margin-1.2.3.zip.sha256"]);
  const hash = sha256(join(made.out, "Margin-1.2.3.zip"));
  assert.equal(readFileSync(join(made.out, "Margin-1.2.3.zip.sha256"), "utf8"), `${hash}  Margin-1.2.3.zip\n`);
  assert.equal(made.stdout.split("\n").at(-2), `package: ${made.out}/Margin-1.2.3.zip, sha256 ${hash}`);
});

test("the zip holds Margin.app at its top, with the bundle's symlink still a symlink", () => {
  const made = pack(app());
  assert.equal(made.status, 0, made.stderr);
  const place = mkdtempSync(join(tmpdir(), "margin-package-unpacked-"));
  const unpacked = spawnSync("ditto", ["-x", "-k", join(made.out, "Margin-1.2.3.zip"), place], { encoding: "utf8" });
  assert.equal(unpacked.status, 0, unpacked.stderr);
  assert.deepEqual(readdirSync(place), ["Margin.app"]);
  assert.equal(readlinkSync(join(place, "Margin.app/Contents/Resources/current")), "data");
});

test("an app whose signature no longer holds is refused, and nothing is written", () => {
  const broken = app();
  appendFileSync(join(broken, "Contents/Resources/data/words.txt"), "changed after signing\n");
  const made = pack(broken);
  assert.equal(made.status, 1);
  assert.equal(made.stderr.split("\n").at(-2), `package: the check refused ${broken}`);
  assert.deepEqual(readdirSync(made.out), []);
});

test("a copy that fails the check once unpacked is refused, and the zip and checksum are taken away", () => {
  const original = app();
  // Passes the app it was given and refuses any other path, as an unpacked copy that lost its seal would be.
  const made = pack(original, check(`[ "$1" = "${original}" ] && exec codesign --verify --deep --strict "$1"\nexit 1`));
  assert.equal(made.status, 1);
  assert.equal(made.stderr.split("\n").at(-2), "package: the copy unpacked from Margin-1.2.3.zip fails the check");
  assert.deepEqual(readdirSync(made.out), []);
});

test("a version that is not three numbers is refused before anything is written", () => {
  const made = pack(app("1.2"));
  assert.equal(made.status, 1);
  assert.equal(made.stderr, "package: the app's version is 1.2, not three numbers such as 1.2.3\n");
  assert.deepEqual(readdirSync(made.out), []);
});

// M30.R P1.1: an earlier run's zip outlived a refused one, and make cask then took it as current.
test("a refused run takes away the zip and checksum an earlier run left", () => {
  const broken = app();
  appendFileSync(join(broken, "Contents/Resources/data/words.txt"), "changed after signing\n");
  const out = mkdtempSync(join(tmpdir(), "margin-package-out-"));
  writeFileSync(join(out, "Margin-1.2.3.zip"), "an earlier zip\n");
  writeFileSync(join(out, "Margin-1.2.3.zip.sha256"), "an earlier checksum\n");
  const made = spawnSync(script, [broken], { env: { ...process.env, OUT: out, PACKAGE_CHECK: check() }, encoding: "utf8" });
  assert.equal(made.status, 1);
  assert.deepEqual(readdirSync(out), []);
});
