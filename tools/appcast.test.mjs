import { strict as assert } from "node:assert";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { emptyFeed, notesHTML, withItem } from "./appcast.mjs";

// M39.10: each release adds one signed item to packaging/appcast.xml, the feed Sparkle reads once a
// day. A stand-in signer takes the place of sign_update, so no test reads the owner's keychain.

const item = (version) => ({ version, date: "Sun, 15 Nov 2026 20:00:00 +0000", notes: "<p>Notes</p>", length: 9403757, signature: "A".repeat(86) + "==" });

test("release notes become the HTML Sparkle shows, with marks escaped", () => {
  assert.equal(
    notesHTML("Margin 0.1.6, a notebook.\n\n## New\n\n- **Show in Dock.** Click `Margin` in the Dock.\n- A <tag> & more, see [the guide](https://tayler-id.github.io/margin-releases/).\n"),
    '<p>Margin 0.1.6, a notebook.</p>\n<h3>New</h3>\n<ul>\n<li><b>Show in Dock.</b> Click <code>Margin</code> in the Dock.</li>\n<li>A &lt;tag&gt; &amp; more, see <a href="https://tayler-id.github.io/margin-releases/">the guide</a>.</li>\n</ul>\n',
  );
});

test("a release goes first in the feed, the older ones stay, and a version already there is refused", () => {
  const one = withItem(emptyFeed, item("0.1.6"));
  const two = withItem(one, item("0.1.7"));
  assert.deepEqual([...two.matchAll(/<sparkle:version>([^<]+)</g)].map((m) => m[1]), ["0.1.7", "0.1.6"]);
  assert.match(two, /<enclosure url="https:\/\/github\.com\/tayler-id\/margin-releases\/releases\/download\/v0\.1\.7\/Margin-0\.1\.7\.zip" length="9403757" type="application\/octet-stream" sparkle:edSignature="A{86}=="\/>/);
  assert.match(two, /<sparkle:minimumSystemVersion>26\.0<\/sparkle:minimumSystemVersion>/);
  assert.throws(() => withItem(two, item("0.1.6")), /0\.1\.6 is in the feed already/);
});

test("the command signs the zip, checks the length against the file, and writes the feed", () => {
  const dir = mkdtempSync(join(tmpdir(), "appcast-"));
  const zip = join(dir, "Margin-0.1.6.zip");
  writeFileSync(zip, "zip bytes");
  const notes = join(dir, "notes.md");
  writeFileSync(notes, "## New\n\n- One thing.\n");
  const feed = join(dir, "appcast.xml");
  const signer = (length) => {
    const path = join(dir, `sign-${length}`);
    writeFileSync(path, `#!/bin/sh\necho 'sparkle:edSignature="${"B".repeat(86)}==" length="${length}"'\n`);
    chmodSync(path, 0o755);
    return path;
  };
  execFileSync("node", ["tools/appcast.mjs", zip, "0.1.6", notes, feed], { env: { ...process.env, SPARKLE_SIGN: signer(9) } });
  assert.match(readFileSync(feed, "utf8"), /sparkle:edSignature="B{86}=="/);
  assert.throws(() => execFileSync("node", ["tools/appcast.mjs", zip, "0.1.7", notes, feed], { env: { ...process.env, SPARKLE_SIGN: signer(10) }, stdio: "pipe" }), /signed 10 bytes, but the zip has 9/);
});
