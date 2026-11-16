import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const tools = dirname(fileURLToPath(import.meta.url));
const script = join(tools, "notarize.sh");
const ID = "2efe2717-52ef-43a5-96dc-0797e4ca1041";
// notarytool's own words for a profile the keychain lacks, as it wrote them to stderr on this Mac on
// 2026-11-15, with exit status 69.
const NO_PROFILE = `echo "Error: No Keychain password item found for profile: margin-notary" >&2; echo "" >&2; echo "Run 'notarytool store-credentials' to create another credential profile." >&2; exit 69`;

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Margin</string>
<key>CFBundleIdentifier</key><string>com.example.margin-notarize-test</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.2.3</string>
</dict></plist>
`;

function stub(dir, name, body) {
  writeFileSync(join(dir, name), `#!/bin/sh\necho "${name} $*" >> "$CALLS"\n${body}\n`, { mode: 0o755 });
}

// A small app signed ad hoc and packed by tools/package.sh, with stand-ins for xcrun and spctl
// first on PATH that write each call to a file and answer as the scenario says.
function setUp(scenario = {}) {
  const dir = mkdtempSync(join(tmpdir(), "margin-notarize-"));
  const app = join(dir, "Margin.app");
  mkdirSync(join(app, "Contents/MacOS"), { recursive: true });
  writeFileSync(join(app, "Contents/Info.plist"), plist);
  copyFileSync("/usr/bin/true", join(app, "Contents/MacOS/Margin"));
  assert.equal(spawnSync("codesign", ["--force", "--sign", "-", app]).status, 0);
  const check = join(dir, "check");
  writeFileSync(check, '#!/bin/sh\nexec codesign --verify --deep --strict "$1"\n', { mode: 0o755 });
  const out = join(dir, "out");
  const env = { ...process.env, OUT: out, PACKAGE_CHECK: check, CALLS: join(dir, "calls") };
  const packed = spawnSync(join(tools, "package.sh"), [app], { env, encoding: "utf8" });
  assert.equal(packed.status, 0, packed.stderr);
  writeFileSync(env.CALLS, "");
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const answer = scenario.answer ?? `{"id":"${ID}","status":"Accepted","message":"Processing complete"}`;
  stub(bin, "xcrun", `case "$1 $2" in
  "notarytool submit") ${scenario.noProfile ? NO_PROFILE : scenario.noAnswer ? `echo "Error: The network connection was lost." >&2; exit 1` : `printf '%s\\n' '${answer}'; exit ${scenario.submitExit ?? 0}`} ;;
  "notarytool log") echo "the log of $3" > "$6" ;;
  "stapler staple") ${scenario.stapleExit ? `exit ${scenario.stapleExit}` : scenario.stapleBreaks ? `echo "ticket" >> "$3/Contents/Info.plist"` : `echo "ticket" > "$3/Contents/CodeResources"`} ;;
  "stapler validate") exit ${scenario.validateExit ?? 0} ;;
esac`);
  stub(bin, "spctl", `printf '%s: ${scenario.spctlExit ? "rejected\\nsource=Unnotarized Developer ID" : "accepted\\nsource=Notarized Developer ID"}\\n' "$5" >&2; exit ${scenario.spctlExit ?? 0}`);
  env.PATH = `${bin}:${process.env.PATH}`;
  return { app, out, env, dir };
}

function notarize(made) {
  const result = spawnSync(script, [made.app], { env: made.env, encoding: "utf8" });
  const calls = readFileSync(made.env.CALLS, "utf8").replace(/\/[^ ]*margin-notarized\.[^/ ]+\//g, "<copy>/").trimEnd().split("\n").filter(Boolean);
  return { ...result, calls };
}

const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

test("an accepted submission is logged, stapled, packed again and checked on the copy the zip holds", () => {
  const made = setUp();
  const run = notarize(made);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.calls, [
    `xcrun notarytool submit ${made.out}/Margin-1.2.3.zip --keychain-profile margin-notary --wait --timeout 1h --output-format json`,
    `xcrun notarytool log ${ID} --keychain-profile margin-notary ${made.out}/notarize-1.2.3-log.json`,
    `xcrun stapler staple ${made.app}`,
    "xcrun stapler validate <copy>/Margin.app",
    "spctl --assess --type execute -vv <copy>/Margin.app",
  ]);
  const hash = sha256(join(made.out, "Margin-1.2.3.zip"));
  assert.equal(readFileSync(join(made.out, "Margin-1.2.3.zip.sha256"), "utf8"), `${hash}  Margin-1.2.3.zip\n`);
  assert.equal(readFileSync(join(made.out, "notarize-1.2.3-log.json"), "utf8"), `the log of ${ID}\n`);
  // The zip was packed again after stapling, so it holds the ticket stapler wrote into the bundle.
  const place = mkdtempSync(join(tmpdir(), "margin-notarize-unpacked-"));
  assert.equal(spawnSync("ditto", ["-x", "-k", join(made.out, "Margin-1.2.3.zip"), place]).status, 0);
  const ticket = join(place, "Margin.app/Contents/CodeResources");
  assert.equal(existsSync(ticket), true, "the zip holds no stapled ticket");
  assert.equal(readFileSync(ticket, "utf8"), "ticket\n");
  assert.equal(run.stdout.split("\n").at(-2), `notarize: ${made.out}/Margin-1.2.3.zip is notarized and stapled, sha256 ${hash}`);
});

test("a submission Apple refuses stops before stapling, with its status and its log", () => {
  for (const submitExit of [0, 1]) {
    const made = setUp({ answer: `{"id":"${ID}","status":"Invalid","message":"Processing complete"}`, submitExit });
    const run = notarize(made);
    assert.equal(run.status, 1);
    assert.deepEqual(run.calls, [
      `xcrun notarytool submit ${made.out}/Margin-1.2.3.zip --keychain-profile margin-notary --wait --timeout 1h --output-format json`,
      `xcrun notarytool log ${ID} --keychain-profile margin-notary ${made.out}/notarize-1.2.3-log.json`,
    ]);
    assert.equal(run.stderr.split("\n").at(-2), `notarize: Apple answered Invalid for Margin-1.2.3.zip, notarytool exited ${submitExit}, its log is ${made.out}/notarize-1.2.3-log.json`);
    assert.deepEqual(readdirSync(made.out).filter((name) => name.endsWith(".zip")), []);
  }
});

test("with no profile it stops at the submission and names the one command the owner runs", () => {
  const made = setUp({ noProfile: true });
  const run = notarize(made);
  assert.equal(run.status, 2);
  assert.equal(run.calls.length, 1);
  assert.equal(
    run.stderr,
    "notarize: this Mac holds no notary profile named margin-notary. The owner stores one once, with an app-specific password:\n" +
      "  xcrun notarytool store-credentials margin-notary --apple-id <Apple ID> --team-id 2F5R44A29W\n",
  );
  assert.equal(existsSync(join(made.out, "Margin-1.2.3.zip")), true, "the zip is kept");
});

test("a stapled copy that stapler or spctl refuses is not left to publish", () => {
  for (const [scenario, last, words] of [
    [{ validateExit: 65 }, "xcrun stapler validate <copy>/Margin.app", "notarize: stapler validate exited 65 on the copy unpacked from Margin-1.2.3.zip"],
    [{ spctlExit: 3 }, "spctl --assess --type execute -vv <copy>/Margin.app", "notarize: spctl exited 3 on the copy unpacked from Margin-1.2.3.zip"],
  ]) {
    const made = setUp(scenario);
    const run = notarize(made);
    assert.equal(run.status, 1);
    assert.equal(run.calls.at(-1), last);
    assert.equal(run.stderr.split("\n").at(-2), words);
    assert.equal(existsSync(join(made.out, "Margin-1.2.3.zip")), false);
    assert.equal(existsSync(join(made.out, "Margin-1.2.3.zip.sha256")), false);
  }
});

test("without M30.1's zip it asks for make package and calls nothing", () => {
  const made = setUp();
  spawnSync("rm", ["-f", join(made.out, "Margin-1.2.3.zip")]);
  const run = notarize(made);
  assert.equal(run.status, 1);
  assert.deepEqual(run.calls, []);
  assert.equal(run.stderr, `notarize: there is no ${made.out}/Margin-1.2.3.zip, so run make package first\n`);
});

// M30.R P2.2: a submission nobody answered took away a zip Apple had refused nothing about.
test("a submission with no answer, or a staple that cannot reach Apple, keeps the zip for another try", () => {
  for (const [scenario, words] of [
    [{ noAnswer: true }, "notarize: notarytool gave no answer and exited 1, so the zip is kept for another try"],
    [{ stapleExit: 65 }, "notarize: stapler staple exited 65, so the zip is kept unstapled for another try"],
  ]) {
    const made = setUp(scenario);
    const before = readFileSync(join(made.out, "Margin-1.2.3.zip"));
    const run = notarize(made);
    assert.equal(run.status, 1);
    assert.equal(run.stderr.split("\n").at(-2), words);
    assert.deepEqual(readFileSync(join(made.out, "Margin-1.2.3.zip")), before);
    assert.equal(existsSync(join(made.out, "Margin-1.2.3.zip.sha256")), true);
  }
});

test("a staple that breaks the signature stops before anything is left to publish", () => {
  const made = setUp({ stapleBreaks: true });
  const run = notarize(made);
  assert.equal(run.status, 1);
  assert.equal(run.stderr.split("\n").at(-2), "notarize: tools/package.sh could not pack the stapled app");
  assert.deepEqual(readdirSync(made.out).filter((name) => name.startsWith("Margin-")), []);
});

// M30.R P2.3: PlistBuddy's words for a missing file became the version.
test("an app with no version is refused by name", () => {
  const made = setUp();
  spawnSync("rm", [join(made.app, "Contents/Info.plist")]);
  const run = notarize(made);
  assert.equal(run.status, 1);
  assert.deepEqual(run.calls, []);
  assert.equal(run.stderr, "notarize: the app's version is missing, not three numbers such as 1.2.3\n");
});
