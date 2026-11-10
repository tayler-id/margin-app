import { expect, test } from "vitest";
import type { ExtensionName } from "../flavors/names";
import { slashInsert, slashItems, slashRows } from "./slash";

const every = () => true;
const titles = (query: string, has: (name: ExtensionName) => boolean = every) => slashRows(query, has).map(({ title }) => title);
const item = (title: string) => {
  const found = slashItems.find((row) => row.title === title);
  if (!found) throw new Error(`no row ${title}`);
  return found;
};

test("the rows come in the spec's order", () => {
  expect(titles("")).toEqual([
    "Heading 1",
    "Heading 2",
    "Heading 3",
    "Bullet list",
    "Numbered list",
    "Task",
    "Quote",
    "Code block",
    "Table",
    "Divider",
    "Image",
    "Math block",
    "Calc block",
    "Mermaid diagram",
    "Callout",
  ]);
});

test("typing filters the rows, ignoring case", () => {
  expect(titles("head")).toEqual(["Heading 1", "Heading 2", "Heading 3"]);
  expect(titles("HEAD")).toEqual(["Heading 1", "Heading 2", "Heading 3"]);
  expect(titles("heading 2")).toEqual(["Heading 2"]);
  expect(titles("calc")).toEqual(["Calc block"]);
  expect(titles("list")).toEqual(["Bullet list", "Numbered list"]);
  expect(titles("nothing")).toEqual([]);
});

test("Mermaid and Callout show only in flavors that render them", () => {
  expect(titles("", () => false)).not.toContain("Mermaid diagram");
  expect(titles("", () => false)).not.toContain("Callout");
  expect(titles("", (name) => name === "mermaid")).toContain("Mermaid diagram");
  expect(titles("", (name) => name === "callouts")).toContain("Callout");
  expect(titles("", (name) => name === "githubAlerts")).toContain("Callout");
});

test("a row shows the keys its shortcut uses", () => {
  expect(Object.fromEntries(slashItems.filter(({ keys }) => keys).map(({ title, keys }) => [title, keys]))).toEqual({
    "Heading 1": "⌥⌘1",
    "Heading 2": "⌥⌘2",
    "Heading 3": "⌥⌘3",
    "Bullet list": "⇧⌘8",
    "Numbered list": "⇧⌘7",
    Task: "⇧⌘T",
    "Code block": "⇧⌘K",
  });
});

for (const [title, insert, typedAt] of [
  ["Heading 1", "# ", 2],
  ["Heading 3", "### ", 4],
  ["Bullet list", "- ", 2],
  ["Numbered list", "1. ", 3],
  ["Task", "- [ ] ", 6],
  ["Quote", "> ", 2],
  ["Code block", "```\n\n```", 4],
  ["Table", "|  |  |\n| --- | --- |\n|  |  |", 2],
  ["Divider", "---\n\n", 5],
  ["Image", "![]()", 4],
  ["Math block", "$$\n\n$$", 3],
  ["Calc block", "```calc\n\n```", 8],
  ["Mermaid diagram", "```mermaid\n\n```", 11],
  ["Callout", "> [!NOTE]\n> ", 12],
] as const) {
  test(`${title} inserts its block with the caret where typing goes next`, () => {
    expect(slashInsert(item(title), "")).toEqual({ insert, caret: typedAt });
  });
}

test("a block after text on the line starts on a line of its own", () => {
  expect(slashInsert(item("Code block"), "Some words ")).toEqual({ insert: "\n\n```\n\n```", caret: 6 });
  expect(slashInsert(item("Task"), "Some words ")).toEqual({ insert: "\n\n- [ ] ", caret: 8 });
});

test("spaces before the slash do not count as text on the line", () => {
  expect(slashInsert(item("Task"), "   ")).toEqual({ insert: "- [ ] ", caret: 6 });
});
