import { expect, test } from "vitest";
import type { ExtensionName } from "../flavors/names";
import { parseSnippet } from "../snippets/parse";
import { diagramRows, slashInsert, slashItems, slashParts, slashRows, snippetRows, templateRows } from "./slash";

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
    "SQL block",
    "HTML block",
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

test("HTML block opens a {=html} fence with the caret inside, on a line of its own (M38.5)", () => {
  expect(slashInsert(item("HTML block"), "")).toEqual({ insert: "```{=html}\n\n```", caret: 11 });
  expect(slashInsert(item("HTML block"), "Some words ")).toEqual({ insert: "\n\n```{=html}\n\n```", caret: 13 });
  expect(titles("html")).toEqual(["HTML block"]);
});

test("SQL block opens a sql fence with the caret inside", () => {
  expect(slashInsert(item("SQL block"), "")).toEqual({ insert: "```sql\n\n```", caret: 7 });
  expect(slashInsert(item("SQL block"), "Some words ")).toEqual({ insert: "\n\n```sql\n\n```", caret: 9 });
});

test("a row with a snippet body gives the engine its parts, after a gap when text is on the line", () => {
  expect(slashParts(item("Calc block"), "")).toEqual([
    { kind: "text", text: "```calc\n" },
    { kind: "field", index: 0, default: "" },
    { kind: "text", text: "\n```" },
  ]);
  expect(slashParts(item("SQL block"), "Some words ")).toEqual([
    { kind: "text", text: "\n\n```sql\n" },
    { kind: "field", index: 0, default: "" },
    { kind: "text", text: "\n```" },
  ]);
  expect(slashParts(item("Task"), "")).toBeNull();
});

const templates = [
  { name: "Meeting notes", body: "# $TITLE\n\n${1:who}" },
  { name: "Spec", body: "s" },
];

test("each template is a row under Templates, in the order given", () => {
  expect(templateRows("", templates)).toEqual([
    { title: "Meeting notes", body: "# $TITLE\n\n${1:who}", section: "Templates" },
    { title: "Spec", body: "s", section: "Templates" },
  ]);
});

test("typing filters the templates by name, ignoring case", () => {
  expect(templateRows("SPE", templates).map(({ title }) => title)).toEqual(["Spec"]);
  expect(templateRows("notes", templates).map(({ title }) => title)).toEqual(["Meeting notes"]);
  expect(templateRows("zzz", templates)).toEqual([]);
});

test("a template row carries fields for the engine", () => {
  const [row] = templateRows("meet", templates);
  expect(row && slashParts(row, "")).toEqual([
    { kind: "text", text: "# " },
    { kind: "variable", name: "TITLE" },
    { kind: "text", text: "\n\n" },
    { kind: "field", index: 1, default: "who" },
  ]);
});

const yours = [
  { name: "Signature", trigger: "sig", scope: "prose" as const, parts: parseSnippet("Best,\n${1:Tayler}") },
  { name: "Select", trigger: "sel", scope: { fence: "sql" }, parts: parseSnippet("SELECT 1;") },
  { name: "Divider line", trigger: "", scope: "prose" as const, parts: parseSnippet("---") },
];

test("each of the user's prose snippets is a row under Snippets, and one for a fence is not", () => {
  expect(snippetRows("", yours).map(({ title, section }) => [title, section])).toEqual([
    ["Signature", "Snippets"],
    ["Divider line", "Snippets"],
  ]);
});

test("typing filters the snippets by name or by trigger, ignoring case", () => {
  expect(snippetRows("SIG", yours).map(({ title }) => title)).toEqual(["Signature"]);
  expect(snippetRows("line", yours).map(({ title }) => title)).toEqual(["Divider line"]);
  expect(snippetRows("sel", yours)).toEqual([]);
  const regards = [{ name: "Regards", trigger: "bye", scope: "prose" as const, parts: parseSnippet("Kind regards") }];
  expect(snippetRows("BYE", regards).map(({ title }) => title)).toEqual(["Regards"]);
  expect(snippetRows("zzz", yours)).toEqual([]);
});

test("a snippet row goes in where the caret is, with no blank line before it", () => {
  const [row] = snippetRows("sig", yours);
  expect(row && slashParts(row, "Some words ")).toEqual([
    { kind: "text", text: "Best,\n" },
    { kind: "field", index: 1, default: "Tayler" },
  ]);
  expect(row && slashInsert(row, "Some words ")).toEqual({ insert: "Best,\nTayler", caret: 6 });
});

test("a block after text on the line starts on a line of its own", () => {
  expect(slashInsert(item("Code block"), "Some words ")).toEqual({ insert: "\n\n```\n\n```", caret: 6 });
  expect(slashInsert(item("Task"), "Some words ")).toEqual({ insert: "\n\n- [ ] ", caret: 8 });
});

test("spaces before the slash do not count as text on the line", () => {
  expect(slashInsert(item("Task"), "   ")).toEqual({ insert: "- [ ] ", caret: 6 });
});

const diagrams = (query: string, has: (name: ExtensionName) => boolean = every) => diagramRows(query, has).map(({ title }) => title);

test("each diagram template is a row under Diagrams, in a flavor that draws Mermaid", () => {
  expect(diagrams("")).toEqual(["Flowchart", "Sequence diagram", "State diagram", "Entity relationship diagram"]);
  expect(diagrams("", (name) => name === "mermaid")).toEqual(["Flowchart", "Sequence diagram", "State diagram", "Entity relationship diagram"]);
  expect([...new Set(diagramRows("", every).map(({ section }) => section))]).toEqual(["Diagrams"]);
  expect(diagrams("", (name) => name !== "mermaid")).toEqual([]);
});

test("typing filters the diagram templates by name, ignoring case, and all four answer to diagram", () => {
  expect(diagrams("flow")).toEqual(["Flowchart"]);
  expect(diagrams("SEQ")).toEqual(["Sequence diagram"]);
  expect(diagrams("relationship")).toEqual(["Entity relationship diagram"]);
  expect(diagrams("sta")).toEqual(["State diagram"]);
  expect(diagrams("DIAGRAM")).toEqual(["Flowchart", "Sequence diagram", "State diagram", "Entity relationship diagram"]);
  expect(diagrams("flowchart d")).toEqual(["Flowchart"]);
  expect(diagrams("zzz")).toEqual([]);
});

test("a diagram row puts its template in a mermaid block, with the caret on its first name", () => {
  const [, sequence] = diagramRows("", every);
  const block = "```mermaid\nsequenceDiagram\n    participant A as Client\n    participant B as Server\n    A->>B: Request\n    B-->>A: Response\n```";
  expect(sequence && slashInsert(sequence, "")).toEqual({ insert: block, caret: block.indexOf("Client") });
  expect(sequence && slashInsert(sequence, "Some words ")).toEqual({ insert: `\n\n${block}`, caret: block.indexOf("Client") + 2 });
});
