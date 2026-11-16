import { expect, test } from "vitest";
import { headingsOf, navOf, parsePage, routeOf, searchPages } from "./pages";

// M39.2: the Help viewer's pages, read from Markdown with front matter, laid out by section, and
// searched by title, heading and text.

const find = parsePage("find-and-create", "---\ntitle: Find and create notes\nsection: Notes\norder: 1\nsummary: Find any note by typing, or make one.\n---\n# Find and create notes\n\nType to find.\n\n## Search as you type\n\nThe list follows each key.\n\n```text\n## not a heading\n```\n\n## Create a note\n\nPress Return on the Create row.\n");
const install = parsePage("install", "---\ntitle: Install Margin\nsection: Get started\norder: 1\nsummary: Install with Homebrew.\n---\n# Install Margin\n\nRun brew.\n");
const trash = parsePage("trash", "---\ntitle: Delete and restore notes\nsection: Notes\norder: 3\nsummary: Move a note to the Trash.\n---\n# Delete and restore notes\n\nPress ⌘⌫ to move a note to the Trash.\n");

test("a page's front matter gives its title, section, order and summary, and its body follows", () => {
  expect([find.slug, find.title, find.section, find.order, find.summary]).toEqual(["find-and-create", "Find and create notes", "Notes", 1, "Find any note by typing, or make one."]);
  expect(find.body.startsWith("# Find and create notes\n")).toBe(true);
});

test("a page with no front matter is refused with its name", () => {
  expect(() => parsePage("bare", "# Bare\n")).toThrow("bare has no front matter");
});

test("the sidebar lists the sections in the guide's order, each page by its order", () => {
  expect(navOf([trash, find, install]).map(({ section, pages }) => [section, pages.map((page) => page.slug)])).toEqual([
    ["Get started", ["install"]],
    ["Notes", ["find-and-create", "trash"]],
  ]);
});

test("a page's headings are its H2s outside code, each with an anchor", () => {
  expect(headingsOf(find.body)).toEqual([
    { id: "search-as-you-type", text: "Search as you type" },
    { id: "create-a-note", text: "Create a note" },
  ]);
});

test("search finds every word in a page, ranks a title above a heading above the text, and quotes the text around the match", () => {
  expect(searchPages([install, find, trash], "note").map((hit) => hit.slug)).toEqual(["find-and-create", "trash"]);
  expect(searchPages([install, find, trash], "create row")).toEqual([{ slug: "find-and-create", title: "Find and create notes", heading: "Create a note", snippet: "Press Return on the Create row." }]);
  expect(searchPages([install, find, trash], "trash ⌘⌫")[0]?.slug).toBe("trash");
  expect(searchPages([install, find, trash], "  ")).toEqual([]);
  expect(searchPages([install, find, trash], "nothing here")).toEqual([]);
});

test("search ranks the page that says a word most among equal matches, and its snippets read as prose", () => {
  const files = parsePage("files", "---\ntitle: Files\nsection: Notes\norder: 4\nsummary: Files.\n---\n# Files\n\n## Settings files\n\n| File | What it holds |\n| --- | --- |\n| `.margin/schema.json` | Naming for SQL. |\n");
  const review = parsePage("review", "---\ntitle: Review\nsection: SQL\norder: 2\nsummary: Review.\n---\n# Review\n\n## What it checks\n\n- A name that breaks the naming in `.margin/schema.json`.\n");
  const schema = parsePage("schema", "---\ntitle: Schema blocks\nsection: SQL\norder: 1\nsummary: Schema.\n---\n# Schema blocks\n\n## Naming\n\nPut a `.margin/schema.json` file in the folder.\n\nEdit schema.json and save.\n\nA bad schema.json keeps the defaults.\n");
  expect(searchPages([files, review, schema], "schema.json")).toEqual([
    { slug: "schema", title: "Schema blocks", heading: "Naming", snippet: "Put a .margin/schema.json file in the folder." },
    { slug: "files", title: "Files", heading: "Settings files", snippet: ".margin/schema.json · Naming for SQL." },
    { slug: "review", title: "Review", heading: "What it checks", snippet: "A name that breaks the naming in .margin/schema.json." },
  ]);
});

test("a hash names a page and an anchor, and an empty one names the first page", () => {
  expect(routeOf("#/find-and-create/create-a-note")).toEqual({ slug: "find-and-create", anchor: "create-a-note" });
  expect(routeOf("#/install")).toEqual({ slug: "install", anchor: "" });
  expect(routeOf("")).toEqual({ slug: "", anchor: "" });
});
