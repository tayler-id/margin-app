import { expect, test } from "vitest";
import { languageOf, linesRange, snippetFence } from "./repo-snippet";

// M36.4: a snippet from a repository records where its lines came from and their hash (D50).

test("a snippet is a fence in the file's language with its origin and hash", () => {
  expect(snippetFence({ repository: "api", path: "src/user.ts", from: 2, to: 3, text: "b\nc", sha: "6c516cfc306e" })).toBe("```ts origin=api/src/user.ts#L2-L3 sha=6c516cfc306e\nb\nc\n```");
  expect(snippetFence({ repository: "my api", path: "lib/My File.py", from: 4, to: 4, text: "x = 1", sha: "0123456789ab" })).toBe("```python origin=my%20api/lib/My%20File.py#L4-L4 sha=0123456789ab\nx = 1\n```");
});

test("a file's language comes from its extension, and an unknown one is text", () => {
  expect(["src/user.ts", "app.py", "model.rb", "main.go", "schema.prisma", "q.sql", "Makefile", "notes.weird"].map(languageOf)).toEqual(["ts", "python", "ruby", "go", "prisma", "sql", "text", "text"]);
});

test("lines are typed as a range or one line, and a backward or empty range is refused", () => {
  expect(["10-20", "7", " 3 - 5 ", "20-10", "x", "0-2", ""].map(linesRange)).toEqual([[10, 20], [7, 7], [3, 5], undefined, undefined, undefined, undefined]);
});
