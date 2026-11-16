import { expect, test } from "vitest";
import { ancestorsOf, contextOf, contextKindOf, importsOf, resolveImport } from "./agent-context";

// M24.571: an agent instruction file's context, its imports and the files an agent loads with it.

test("a file's kind comes from its name, and any other note has none", () => {
  expect(["CLAUDE.md", "docs/CLAUDE.local.md", "pkg/AGENTS.md", "GEMINI.md", "Notes.md"].map(contextKindOf)).toEqual(["claude", "claude", "agents", "gemini", null]);
});

test("an import is an @ path outside code, with trailing punctuation off, an escaped space kept, and a quoted one or an address left alone", () => {
  expect(importsOf('See @README and @docs/git.md.\nAsk me@example.com.\n`see @code.md` stays.\n```\n@fenced.md\n```\nAlso @my\\ notes.md and "@quoted.md".\n')).toEqual(["README", "docs/git.md", "my notes.md"]);
});

test("an import resolves from the importing file's folder, and one outside the notes folder or from home resolves to nothing", () => {
  expect(resolveImport("docs/CLAUDE.md", "guide.md")).toBe("docs/guide.md");
  expect(resolveImport("docs/api/CLAUDE.md", "../shared/rules.md")).toBe("docs/shared/rules.md");
  expect(resolveImport("docs/CLAUDE.md", "./x.md")).toBe("docs/x.md");
  expect(resolveImport("CLAUDE.md", "../outside.md")).toBeNull();
  expect(resolveImport("CLAUDE.md", "~/.claude/mine.md")).toBeNull();
  expect(resolveImport("CLAUDE.md", "/etc/rules.md")).toBeNull();
});

test("the files loaded with one come root first: Claude Code's CLAUDE.md, .claude/CLAUDE.md and CLAUDE.local.md in each folder above, and AGENTS.md or GEMINI.md alone for theirs", () => {
  expect(ancestorsOf("docs/api/CLAUDE.md")).toEqual(["CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md", "docs/CLAUDE.md", "docs/.claude/CLAUDE.md", "docs/CLAUDE.local.md", "docs/api/.claude/CLAUDE.md", "docs/api/CLAUDE.local.md"]);
  expect(ancestorsOf("pkg/web/AGENTS.md")).toEqual(["AGENTS.md", "pkg/AGENTS.md"]);
  expect(ancestorsOf("GEMINI.md")).toEqual([]);
});

const files: Record<string, string> = {
  "CLAUDE.md": "# Root\nOne\nTwo\n",
  "docs/guide.md": "Guide @../deep/one.md and @missing.md\n",
  "deep/one.md": "One @two.md\n",
  "deep/two.md": "Two @three.md\n",
  "deep/three.md": "Three @four.md\n",
  "deep/four.md": "Four\n",
};
const read = async (path: string) => (path in files ? { text: files[path] ?? "" } : path.startsWith("..") ? { problem: "Margin reads only files inside the notes folder." } : { missing: true as const });

test("the context lists the files loaded with it, then the imports as a tree, naming what is missing, outside, repeated and past the hops", async () => {
  const rows = await contextOf("docs/CLAUDE.md", "Start @guide.md then @guide.md and @../../out.md\n", read);
  expect(rows.map((row) => [row.group, row.level ?? 0, row.text, row.detail])).toEqual([
    ["Loaded with it", 0, "CLAUDE.md", "3 lines"],
    ["Imports", 0, "docs/guide.md", "1 line"],
    ["Imports", 1, "deep/one.md", "1 line"],
    ["Imports", 2, "deep/two.md", "1 line"],
    ["Imports", 3, "deep/three.md", "1 line"],
    ["Imports", 4, "deep/four.md", "Past the 4 hops Claude Code follows"],
    ["Imports", 1, "docs/missing.md", "Not found"],
    ["Imports", 0, "docs/guide.md", "Imported above"],
    ["Imports", 0, "../../out.md", "Outside the notes folder, not read"],
  ]);
});
