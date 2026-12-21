import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "cask.sh");

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>1.2.3</string></dict></plist>
`;

// An app's Info.plist and the zip make package would have written beside its checksum.
function setUp({ checksum = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "margin-cask-"));
  const app = join(dir, "Margin.app");
  mkdirSync(join(app, "Contents"), { recursive: true });
  writeFileSync(join(app, "Contents/Info.plist"), plist);
  const out = join(dir, "out");
  mkdirSync(out);
  writeFileSync(join(out, "Margin-1.2.3.zip"), "the zip\n");
  const hash = createHash("sha256").update("the zip\n").digest("hex");
  if (checksum) writeFileSync(join(out, "Margin-1.2.3.zip.sha256"), `${hash}  Margin-1.2.3.zip\n`);
  return { app, out, hash };
}

function cask(made, releases) {
  const env = { ...process.env, OUT: made.out };
  if (releases !== undefined) env.RELEASES = releases;
  return spawnSync(script, [made.app], { env, encoding: "utf8" });
}

const written = (made) => readFileSync(join(made.out, "margin.rb"), "utf8");

test("the cask holds the version, the zip's checksum, its URL and each stanza in Homebrew's order", () => {
  const made = setUp();
  const run = cask(made);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(
    written(made),
    [
      'cask "margin" do',
      '  version "1.2.3"',
      `  sha256 "${made.hash}"`,
      "",
      '  url "https://github.com/tayler-id/margin-releases/releases/download/v#{version}/Margin-#{version}.zip"',
      '  name "Margin"',
      '  desc "Markdown notebook with local files and a menu bar shortcut"',
      '  homepage "https://tayler-id.github.io/margin-releases/"',
      "",
      "  auto_updates true",
      "  depends_on macos: :tahoe",
      "",
      '  app "Margin.app"',
      '  binary "#{appdir}/Margin.app/Contents/Helpers/margin"',
      "",
      '  uninstall quit: "com.tayler.margin"',
      "",
      "  zap trash: [",
      '    "~/Library/Application Support/Margin",',
      '    "~/Library/Caches/com.tayler.margin",',
      '    "~/Library/Preferences/com.tayler.margin.plist",',
      '    "~/Library/WebKit/com.tayler.margin",',
      "  ]",
      "end",
      "",
    ].join("\n"),
  );
  assert.equal(run.stdout, `cask: ${made.out}/margin.rb for Margin 1.2.3\n`);
  const parsed = spawnSync("/usr/bin/ruby", ["-c", join(made.out, "margin.rb")], { encoding: "utf8" });
  assert.equal(parsed.stdout, "Syntax OK\n");
});

test("RELEASES moves the URL and nothing else", () => {
  const made = setUp();
  const run = cask(made, "https://downloads.example.com/margin");
  assert.equal(run.status, 0, run.stderr);
  const lines = written(made).split("\n");
  assert.equal(lines[4], '  url "https://downloads.example.com/margin/v#{version}/Margin-#{version}.zip"');
  assert.equal(lines.filter((line) => line.includes("example.com")).length, 1);
});

test("RELEASES that is not a plain https URL is refused, since it goes inside a Ruby string", () => {
  for (const releases of ["http://downloads.example.com", 'https://example.com/"; system("x")', "https://example.com/dl/"]) {
    const made = setUp();
    const run = cask(made, releases);
    assert.equal(run.status, 1, releases);
    assert.equal(run.stderr, `cask: RELEASES must be an https URL with no quote, space or trailing slash, not ${releases}\n`);
    assert.equal(existsSync(join(made.out, "margin.rb")), false);
  }
});

test("a zip that no longer matches its checksum is refused, and no cask is written", () => {
  const made = setUp();
  writeFileSync(join(made.out, "Margin-1.2.3.zip"), "another zip\n");
  const run = cask(made);
  assert.equal(run.status, 1);
  assert.equal(run.stderr, `cask: ${made.out}/Margin-1.2.3.zip does not match its checksum, so run make package again\n`);
  assert.equal(existsSync(join(made.out, "margin.rb")), false);
});

test("a cask ruby -c refuses is not left behind", () => {
  const made = setUp();
  const template = join(made.out, "..", "broken.rb.in");
  writeFileSync(template, 'cask "margin" do\n  version "@VERSION@"\n');
  const run = spawnSync(script, [made.app], { env: { ...process.env, OUT: made.out, CASK_TEMPLATE: template }, encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.equal(run.stderr.split("\n").at(-2), "cask: ruby -c refused the cask");
  assert.equal(existsSync(join(made.out, "margin.rb")), false);
  assert.equal(existsSync(join(made.out, "margin.rb.part")), false);
});

test("without the checksum it asks for make package", () => {
  const made = setUp({ checksum: false });
  const run = cask(made);
  assert.equal(run.status, 1);
  assert.equal(run.stderr, `cask: there is no ${made.out}/Margin-1.2.3.zip.sha256, so run make package first\n`);
  assert.equal(existsSync(join(made.out, "margin.rb")), false);
});

// M30.R P1.2: a refused run left the cask an earlier run wrote, which looks current.
test("a refused run takes away the cask an earlier run left", () => {
  for (const releases of [undefined, "http://downloads.example.com"]) {
    const made = setUp();
    writeFileSync(join(made.out, "Margin-1.2.3.zip"), "another zip\n");
    writeFileSync(join(made.out, "margin.rb"), "an earlier cask\n");
    const run = cask(made, releases);
    assert.equal(run.status, 1);
    assert.equal(existsSync(join(made.out, "margin.rb")), false, String(releases));
  }
});

// M30.R P2.3: PlistBuddy's words for a missing file became the version.
test("an app with no version is refused by name", () => {
  const made = setUp();
  spawnSync("rm", [join(made.app, "Contents/Info.plist")]);
  const run = cask(made);
  assert.equal(run.status, 1);
  assert.equal(run.stderr, "cask: the app's version is missing, not three numbers such as 1.2.3\n");
});
