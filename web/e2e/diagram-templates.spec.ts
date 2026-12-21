import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.13: the slash menu's diagram templates. A row goes in through the snippet engine, so the
// names in it are fields, and the Mermaid the page ships draws each one.

/** Opens a note with the caret at its end, and gives a reader of its text. */
async function open(page: Page, profile = "all", text = ""): Promise<() => Promise<string>> {
  await page.setViewportSize({ width: 760, height: 900 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Diagrams.md", epoch: 1, text, profile, selection: { anchor: text.length, head: text.length } });
  await page.locator(".cm-content").focus();
  let last = text;
  // A flush answers with the text only when it changed since the last one.
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

const list = (page: Page) => page.locator(".cm-tooltip-autocomplete");
const rows = (page: Page) => list(page).locator("li .cm-completionLabel");
const selected = (page: Page) => page.evaluate(() => getSelection()?.toString() ?? "");
const preview = (page: Page) => page.locator("article.preview");

/** The list from top to bottom: each row's name, and each kicker in brackets. */
const listed = (page: Page) =>
  list(page)
    .locator("ul > *")
    .evaluateAll((nodes) => nodes.map((node) => (node.tagName === "LI" ? (node.querySelector(".cm-completionLabel")?.textContent ?? "") : `[${node.textContent ?? ""}]`)));

/** Types a slash query and picks its first row once the list has narrowed to `first`. */
async function pick(page: Page, query: string, first: string): Promise<void> {
  await page.keyboard.type(query);
  await expect(rows(page).first()).toHaveText(first);
  await page.keyboard.press("Enter");
}

const blocks = ["Heading 1", "Heading 2", "Heading 3", "Bullet list", "Numbered list", "Task", "Quote", "Code block", "Table", "Divider", "Image", "Math block", "Calc block", "SQL block", "HTML block", "Mermaid diagram", "Callout"];
const templates = ["Meeting notes", "Spec", "Research", "Journal", "Article", "Schema", "Data dictionary", "Migration plan", "Decision record"];
const diagrams = ["Flowchart", "Sequence diagram", "State diagram", "Entity relationship diagram"];

const fenced = (...lines: string[]): string => ["```mermaid", ...lines, "```"].join("\n");

const kinds = [
  {
    name: "Flowchart",
    query: "/flow",
    text: fenced("flowchart TD", "    A[Start] --> B{Ready?}", "    B -->|Yes| C[Ship it]", "    B -->|No| D[Fix it]", "    D --> B"),
    fields: ["Start", "Ready?", "Ship it", "Fix it"],
    drawn: ["Start", "Ready?", "Yes", "Ship it", "No", "Fix it"],
  },
  {
    name: "Sequence diagram",
    query: "/seq",
    text: fenced("sequenceDiagram", "    participant A as Client", "    participant B as Server", "    A->>B: Request", "    B-->>A: Response"),
    fields: ["Client", "Server", "Request", "Response"],
    drawn: ["Client", "Server", "Request", "Response"],
  },
  {
    name: "State diagram",
    query: "/state",
    text: fenced("stateDiagram-v2", "    [*] --> Idle", "    Idle --> Running: start", "    Running --> Idle: stop", "    Running --> [*]"),
    fields: ["Idle", "Running", "start", "stop"],
    drawn: ["Idle", "Running", "start", "stop"],
  },
  {
    name: "Entity relationship diagram",
    query: "/entity",
    text: fenced("erDiagram", "    CUSTOMER ||--o{ ORDER : places", "    CUSTOMER {", "        int id PK", "        string name", "    }", "    ORDER {", "        int id PK", "        int customer_id FK", "    }"),
    fields: ["CUSTOMER", "ORDER", "places"],
    drawn: ["CUSTOMER", "ORDER", "places", "customer_id", "name"],
  },
] as const;

test("the diagram templates sit under a Diagrams kicker, after the block rows and before the templates", async ({ page }) => {
  await open(page);
  await page.keyboard.type("/");
  await expect(rows(page).first()).toHaveText("Heading 1");
  expect(await listed(page)).toEqual([...blocks, "[Diagrams]", ...diagrams, "[Templates]", ...templates]);
});

test("a note whose flavor draws no Mermaid has no diagram templates", async ({ page }) => {
  await open(page, "commonmark");
  await page.keyboard.type("/");
  await expect(rows(page).first()).toHaveText("Heading 1");
  const shown = await listed(page);
  expect(shown.filter((row) => row.startsWith("["))).toEqual(["[Templates]"]);
  expect(shown.filter((row) => row.includes("iagram") || row === "Flowchart")).toEqual([]);
});

test("typing diagram narrows the list to the empty Mermaid block and the four templates", async ({ page }) => {
  await open(page);
  await page.keyboard.type("/diagram");
  await expect(rows(page).first()).toHaveText("Mermaid diagram");
  expect(await listed(page)).toEqual(["Mermaid diagram", "[Diagrams]", ...diagrams]);
});

for (const kind of kinds) {
  test(`${kind.name} goes in as a mermaid block, and Tab goes through its names`, async ({ page }) => {
    const text = await open(page);
    await pick(page, kind.query, kind.name);
    expect(await text()).toBe(kind.text);
    for (const field of kind.fields) {
      expect(await selected(page)).toBe(field);
      await page.keyboard.press("Tab");
    }
    // After the last name the caret is at the end of the diagram's last line.
    expect(await selected(page)).toBe("");
    await page.keyboard.type(" %% more");
    expect(await text()).toBe(kind.text.replace(/\n```$/, " %% more\n```"));
  });

  test(`the preview draws the ${kind.name} template with its names and no error`, async ({ page }) => {
    await open(page);
    await pick(page, kind.query, kind.name);
    await receive(page, { type: "setMode", mode: "split" });
    await expect(preview(page).locator(".mermaid-diagram svg")).toHaveCount(1, { timeout: 10000 });
    await expect(preview(page).locator("pre.mermaid")).toHaveCount(0);
    const drawn = await preview(page).locator(".mermaid-diagram svg").evaluate((svg) => svg.textContent ?? "");
    expect(kind.drawn.filter((name) => !drawn.includes(name))).toEqual([]);
  });
}

test("a state named once is renamed wherever the template uses it", async ({ page }) => {
  const text = await open(page);
  await pick(page, "/state", "State diagram");
  await page.keyboard.type("Waiting");
  expect(await text()).toBe(fenced("stateDiagram-v2", "    [*] --> Waiting", "    Waiting --> Running: start", "    Running --> Waiting: stop", "    Running --> [*]"));
});

test("after words on the line a template starts on a line of its own", async ({ page }) => {
  const text = await open(page, "all", "Some words ");
  await pick(page, "/seq", "Sequence diagram");
  expect(await text()).toBe(`Some words \n\n${kinds[1].text}`);
  expect(await selected(page)).toBe("Client");
});
