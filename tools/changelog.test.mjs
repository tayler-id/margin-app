// CHANGELOG.md is the record of each published version, and Margin Help's What's new page shows
// the same text, so a release that skips the changelog fails here before it is archived.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { compareVersions } from "./version.mjs";

const changelog = () => readFileSync("CHANGELOG.md", "utf8");
const sections = (text) => [...text.matchAll(/^## (\d+\.\d+\.\d+), (\d{4}-\d{2}-\d{2})$/gm)].map((m) => m[1]);

test("the guide's What's new page is the changelog, between its front matter and its See also", () => {
  const page = "help/pages/whats-new.md";
  assert.ok(existsSync(page), `${page} is missing`);
  const text = readFileSync(page, "utf8");
  const parts = /^---\n[\s\S]*?\n---\n\n([\s\S]*?)\n## See also\n\n((?:- .+\n)+)$/.exec(text);
  assert.ok(parts, `${page} needs front matter, then the changelog, then a See also list and nothing after it`);
  assert.equal(parts[1], changelog());
});

test("the changelog has a section for each version the feed offers and the version being built", () => {
  const listed = sections(changelog());
  const feed = [...readFileSync("packaging/appcast.xml", "utf8").matchAll(/<sparkle:version>([^<]+)</g)].map((m) => m[1]);
  const project = /^\s+MARKETING_VERSION: "([^"]+)"$/m.exec(readFileSync("project.yml", "utf8"))[1];
  for (const version of [...feed, project]) assert.ok(listed.includes(version), `CHANGELOG.md has no section for ${version}`);
});

test("the changelog lists versions newest first, each once", () => {
  const listed = sections(changelog());
  const sorted = [...listed].sort((a, b) => compareVersions(b, a));
  assert.deepEqual(listed, sorted);
  assert.equal(new Set(listed).size, listed.length);
});
