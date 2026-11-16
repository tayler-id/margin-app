import { expect, test } from "vitest";
import { problemRows } from "./frontmatter-check";

// M24.53: each problem is a row at the line of its top key, or at the front matter's first line.

const note = "---\ntitle: 12\nauthor:\n  name: 4\ntags: [a, 3]\n---\n\n# Body\ntitle: not front matter\n";

test("a row names its key path and what is wrong, at the line of its top key, and a missing key or the whole at the first line", () => {
  expect(
    problemRows(note, [
      { path: "title", message: "Must be a string" },
      { path: "author.name", message: "Must be a string" },
      { path: "tags[1]", message: "Must be a string" },
      { path: "status", message: "Missing" },
      { path: "", message: "Must be a mapping" },
    ]),
  ).toEqual([
    { text: "title", detail: "Must be a string", line: 2 },
    { text: "author.name", detail: "Must be a string", line: 3 },
    { text: "tags[1]", detail: "Must be a string", line: 5 },
    { text: "status", detail: "Missing", line: 1 },
    { text: "Front matter", detail: "Must be a mapping", line: 1 },
  ]);
});

test("a quoted key is found, and a key named only in the body is not", () => {
  expect(problemRows('---\n"slug": Big Name\n---\nslug: x\n', [{ path: "slug", message: "Must match ^[a-z-]+$" }, { path: "body", message: "Missing" }])).toEqual([
    { text: "slug", detail: "Must match ^[a-z-]+$", line: 2 },
    { text: "body", detail: "Missing", line: 1 },
  ]);
});
