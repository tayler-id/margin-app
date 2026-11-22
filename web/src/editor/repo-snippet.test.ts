import { expect, test } from "vitest";
import { affectedRows, languageOf, linesRange, snippetAt, snippetFence, updatedSnippet } from "./repo-snippet";

// M36.4: a snippet from a repository records where its lines came from and their hash (D50).

test("a snippet is a fence in the file's language with its origin and hash", () => {
  expect(snippetFence({ repository: "api", path: "src/user.ts", from: 2, to: 3, text: "b\nc", sha: "6c516cfc306e" })).toBe("```ts origin=api/src/user.ts#L2-L3 sha=6c516cfc306e\nb\nc\n```");
  expect(snippetFence({ repository: "my api", path: "lib/My File.py", from: 4, to: 4, text: "x = 1", sha: "0123456789ab" })).toBe("```python origin=my%20api/lib/My%20File.py#L4-L4 sha=0123456789ab\nx = 1\n```");
});

// M36.F3: encodeURI keeps a # and reads a % as an escape, so each part of the path is escaped on its own.
test("a # or a % in a file's name is escaped in the origin and reads back from the fence", () => {
  const hash = snippetFence({ repository: "api", path: "src/page#1.ts", from: 3, to: 5, text: "a\nb\nc", sha: "0123456789ab" });
  expect(hash).toBe("```ts origin=api/src/page%231.ts#L3-L5 sha=0123456789ab\na\nb\nc\n```");
  expect(snippetAt(hash, 40)?.origin).toEqual({ repository: "api", path: "src/page#1.ts", from: 3, to: 5 });
  const percent = snippetFence({ repository: "my api", path: "lib/100%.txt", from: 1, to: 1, text: "x", sha: "0123456789ab" });
  expect(percent).toBe("```text origin=my%20api/lib/100%25.txt#L1-L1 sha=0123456789ab\nx\n```");
  expect(snippetAt(percent, 40)?.origin).toEqual({ repository: "my api", path: "lib/100%.txt", from: 1, to: 1 });
});

test("a file's language comes from its extension, and an unknown one is text", () => {
  expect(["src/user.ts", "app.py", "model.rb", "main.go", "schema.prisma", "q.sql", "Makefile", "notes.weird"].map(languageOf)).toEqual(["ts", "python", "ruby", "go", "prisma", "sql", "text", "text"]);
});

test("lines are typed as a range or one line, and a backward or empty range is refused", () => {
  expect(["10-20", "7", " 3 - 5 ", "20-10", "x", "0-2", ""].map(linesRange)).toEqual([[10, 20], [7, 7], [3, 5], undefined, undefined, undefined, undefined]);
});

// M36.5: Update Snippet and Affected Docs… (D51).
const note = "# Users\n\n```ts origin=api/src/user.ts#L2-L3 sha=6c516cfc306e\nb\nc\n```\n\nAfter\n";

test("the snippet around the caret gives its fence, origin, hash and lines", () => {
  const found = { from: 9, to: 68, open: "```ts origin=api/src/user.ts#L2-L3 sha=6c516cfc306e", body: "b\nc", close: "```", origin: { repository: "api", path: "src/user.ts", from: 2, to: 3 }, sha: "6c516cfc306e" };
  expect(snippetAt(note, note.indexOf("c\n```"))).toEqual(found);
  expect(snippetAt(note, 9)).toEqual(found);
  expect(snippetAt(note, 68)).toEqual(found);
  expect(snippetAt(note, 2)).toBeUndefined();
  expect(snippetAt(note, 70)).toBeUndefined();
  expect(snippetAt("```ts\nx\n```\n", 7)).toBeUndefined();
  expect(snippetAt("```py origin=my%20api/lib/My%20File.py#L4 sha=0123456789AB\nx = 1\n```", 50)?.origin).toEqual({ repository: "my api", path: "lib/My File.py", from: 4, to: 4 });
  expect(snippetAt("```py origin=api sha=0123456789ab\nx = 1\n```", 40)).toBeUndefined();
});

test("an updated snippet keeps its fence and words and takes the new lines and hash", () => {
  const found = snippetAt(note, 40);
  expect(found && updatedSnippet(found, { text: "B\nC\nD", sha: "0123456789ab" })).toBe("```ts origin=api/src/user.ts#L2-L3 sha=0123456789ab\nB\nC\nD\n```");
});

test("each affected row stands under its note and leads with what happened", () => {
  expect(
    affectedRows([
      { note: "Docs/API.md", title: "API", line: 3, kind: "changed", origin: "api/src/user.ts#L2-L3", source: "```ts origin=api/src/user.ts#L2-L3 sha=6c516cfc306e" },
      { note: "Docs/API.md", title: "API", line: 9, kind: "link", origin: "api/src/old.ts", source: "See [old](repo:api/src/old.ts)." },
      { note: "Plan.md", title: "Plan", line: 4, kind: "gone", origin: "api/src/gone.ts#L1-L2", source: "```ts origin=api/src/gone.ts#L1-L2 sha=6c516cfc306e" },
      { note: "Plan.md", title: "Plan", line: 8, kind: "lines", origin: "api/src/user.ts#L4-L9", source: "```ts origin=api/src/user.ts#L4-L9 sha=6c516cfc306e" },
      { note: "Plan.md", title: "Plan", line: 12, kind: "repository", origin: "web/x.ts#L1-L1", source: "```ts origin=web/x.ts#L1-L1 sha=6c516cfc306e" },
    ]).map(({ id, line, source, text, lead, group }) => [id, line, source.slice(0, 9), lead, text, group]),
  ).toEqual([
    ["Docs/API.md", 3, "```ts ori", "Changed", "api/src/user.ts#L2-L3", "Docs/API"],
    ["Docs/API.md", 9, "See [old]", "Link to a gone file", "api/src/old.ts", "Docs/API"],
    ["Plan.md", 4, "```ts ori", "File gone", "api/src/gone.ts#L1-L2", "Plan"],
    ["Plan.md", 8, "```ts ori", "Lines gone", "api/src/user.ts#L4-L9", "Plan"],
    ["Plan.md", 12, "```ts ori", "Not connected", "web/x.ts#L1-L1", "Plan"],
  ]);
});
