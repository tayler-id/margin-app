// CHANGELOG.md is the record of each version, and Margin Help's What's new page shows the same
// text, so a release that skips the changelog fails here before it is archived.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { compareVersions } from "./version.mjs";
import { sections, waitingProblems } from "./changelog.mjs";

const changelog = () => readFileSync("CHANGELOG.md", "utf8");
const feedVersions = () => [...readFileSync("packaging/appcast.xml", "utf8").matchAll(/<sparkle:version>([^<]+)</g)].map((m) => m[1]);
const projectVersion = () => /^\s+MARKETING_VERSION: "([^"]+)"$/m.exec(readFileSync("project.yml", "utf8"))[1];

test("the guide's What's new page is the changelog, between its front matter and its See also", () => {
  const page = "help/pages/whats-new.md";
  assert.ok(existsSync(page), `${page} is missing`);
  const text = readFileSync(page, "utf8");
  const parts = /^---\n[\s\S]*?\n---\n\n([\s\S]*?)\n## See also\n\n((?:- .+\n)+)$/.exec(text);
  assert.ok(parts, `${page} needs front matter, then the changelog, then a See also list and nothing after it`);
  // The bundled page links locally so it works offline. GitHub readers open the same section on the site.
  const online = parts[1].replace(/\]\(([\w-]+)\.md(?:#([\w-]+))?\)/g, (_, slug, heading) =>
    `](https://tayler-id.github.io/margin-releases/#/${slug}${heading ? `/${heading}` : ""})`);
  assert.equal(changelog(), online);
});

test("a heading carries the day its version was published, or says not published yet", () => {
  const text = "# What's new\n\n## 0.1.10, not published yet\n\n- One.\n\n## 0.1.9, 2026-11-21\n\n- Two.\n\n## 0.1.8, soon\n\n## 0.1.7\n";
  assert.deepEqual(sections(text), [
    { version: "0.1.10", published: null },
    { version: "0.1.9", published: "2026-11-21" },
  ]);
});

test("the changelog has a section for each version the feed offers and the version being built", () => {
  const listed = sections(changelog()).map((section) => section.version);
  for (const version of [...feedVersions(), projectVersion()]) assert.ok(listed.includes(version), `CHANGELOG.md has no section for ${version}`);
});

test("the changelog lists versions newest first, each once", () => {
  const listed = sections(changelog()).map((section) => section.version);
  const sorted = [...listed].sort((a, b) => compareVersions(b, a));
  assert.deepEqual(listed, sorted);
  assert.equal(new Set(listed).size, listed.length);
});

test("only the version main builds may say not published yet, and never one the feed offers", () => {
  const text = "## 0.1.10, not published yet\n\n## 0.1.9, not published yet\n\n## 0.1.8, 2026-11-17\n";
  assert.deepEqual(waitingProblems(text, { feed: ["0.1.9", "0.1.8"], project: "0.1.10" }), [
    "0.1.9 says not published yet, and main builds 0.1.10",
    "0.1.9 says not published yet, and the feed offers it",
  ]);
  assert.deepEqual(waitingProblems(text, { feed: ["0.1.10", "0.1.8"], project: "0.1.10" }), [
    "0.1.10 says not published yet, and the feed offers it",
    "0.1.9 says not published yet, and main builds 0.1.10",
  ]);
  assert.deepEqual(waitingProblems("## 0.1.10, 2026-12-01\n\n## 0.1.9, 2026-11-21\n", { feed: ["0.1.9"], project: "0.1.10" }), []);
});

test("the changelog's own headings that say not published yet pass that rule", () => {
  assert.deepEqual(waitingProblems(changelog(), { feed: feedVersions(), project: projectVersion() }), []);
});
