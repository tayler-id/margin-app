import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.53: Check Front Matter lists what in a note's front matter breaks its schema. The page asks
// native for the schema and the folder's map, which this spec answers.

const schema = "type: object\nrequired: [title, status]\nadditionalProperties: false\nproperties:\n  title: { type: string }\n  status: { enum: [draft, review, published] }\n  tags: { type: array, items: { type: string }, uniqueItems: true }\n";
const files: Record<string, unknown> = {
  "schemas/post.yaml": { text: schema },
  ".margin/frontmatter.json": { text: '{"version": 1, "schemas": [{"files": "Blog/**", "schema": "schemas/post.yaml"}]}' },
};

async function open(page: Page, id: string, text: string, answers: Record<string, unknown> = files): Promise<void> {
  await openEditorPage(page);
  await page.evaluate((given) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; path?: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "readProjectFile") return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      return Promise.resolve(given[message.path ?? ""] ?? { missing: true });
    };
  }, answers);
  await receive(page, { type: "openDocument", id, epoch: 1, text, profile: "all" });
  await page.locator(".cm-content").focus();
}

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Check Front Matter");
  await page.keyboard.press("Enter");
}

const list = (page: Page) => page.getByRole("listbox", { name: "Front matter problems" });
const asked = async (page: Page) => (await sent(page)).filter((m) => (m as { type: string }).type === "readProjectFile");

test("the note's own $schema names the schema, the list shows each key and what is wrong, and Enter goes to the key", async ({ page }) => {
  const text = "---\n$schema: schemas/post.yaml\ntitle: 12\ntags: [pier, 3]\n---\n\n# Harbour\n";
  await open(page, "Trip/Harbour.md", text);
  await run(page);
  await expect(list(page).getByRole("option")).toHaveText(["statusMissing", "titleMust be a string", "tags[1]Must be a string"]);
  await expect(page.locator(".cm-outline-empty")).toHaveText("Checked against schemas/post.yaml. Not checked: uniqueItems.");
  expect(await asked(page)).toEqual([{ type: "readProjectFile", id: "Trip/Harbour.md", path: "schemas/post.yaml" }]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(list(page)).toHaveCount(0);
  await page.keyboard.type("X");
  expect(((await receive(page, { type: "flush" })) as { text: string }).text.split("\n")[2]).toBe("Xtitle: 12");
});

test("a note with no $schema takes the first glob in .margin/frontmatter.json, and front matter that follows it says so", async ({ page }) => {
  await open(page, "Blog/Pier.md", "---\ntitle: Pier\nstatus: draft\n---\n");
  await run(page);
  await expect(page.locator(".toast")).toHaveText("The front matter follows schemas/post.yaml.");
  expect((await asked(page)).map((m) => (m as { path: string }).path)).toEqual([".margin/frontmatter.json", "schemas/post.yaml"]);
});

test("no front matter, no schema for the note, and a schema file that is not there each say so", async ({ page }) => {
  await open(page, "Blog/Pier.md", "# Pier\n");
  await run(page);
  await expect(page.locator(".toast")).toHaveText("This note has no YAML front matter.");
  await receive(page, { type: "openDocument", id: "Trip/Pier.md", epoch: 2, text: "---\ntitle: Pier\n---\n", profile: "all" });
  await run(page);
  await expect(page.locator(".toast")).toHaveText("No schema names this note. Add $schema to its front matter, or a glob to .margin/frontmatter.json.");
  await receive(page, { type: "openDocument", id: "Trip/Pier.md", epoch: 3, text: "---\n$schema: ./gone.yaml\n---\n", profile: "all" });
  await run(page);
  await expect(page.locator(".toast")).toHaveText("No file at ./gone.yaml.");
});
