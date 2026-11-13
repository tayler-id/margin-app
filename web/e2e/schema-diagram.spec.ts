import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M22.1: the preview draws an entity-relationship diagram under each sql block that holds a
// table. These run the real Mermaid, so they fail if the text Margin generates stops being
// something Mermaid can read.

const fence = (sql: string): string => "```sql\n" + sql + "\n```\n";
const shop = [
  "CREATE TABLE users (",
  "  id uuid PRIMARY KEY,",
  "  email text NOT NULL UNIQUE",
  ");",
  "CREATE TABLE orders (",
  "  id uuid PRIMARY KEY,",
  "  user_id uuid NOT NULL REFERENCES users (id),",
  "  total numeric(10, 2) NOT NULL",
  ");",
].join("\n");

async function open(page: Page, text: string, mode: "split" | "preview" = "preview"): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 1, text, profile: "all", selection: { anchor: text.length, head: text.length } });
  await receive(page, { type: "setMode", mode });
}

const preview = (page: Page) => page.locator("article.preview");
const diagrams = (page: Page) => preview(page).locator(".mermaid-diagram.schema-diagram");
/** The words Mermaid drew in a diagram, in the order of its SVG. */
const drawn = async (page: Page, at = 0): Promise<string> => (await diagrams(page).nth(at).locator("svg").evaluate((svg) => svg.textContent ?? "")).replace(/\s+/g, " ");

test("a sql block's tables are drawn under it, with their columns, types and keys", async ({ page }) => {
  await open(page, "# Shop\n\n" + fence(shop) + "\nAfter the schema.\n");
  await expect(diagrams(page).locator("svg")).toHaveCount(1, { timeout: 10000 });
  const words = await drawn(page);
  for (const word of ["users", "orders", "email", "user_id", "numeric(10,2)", "PK", "FK", "UK"]) expect(words, word).toContain(word);
  // The diagram sits between its block and what follows the block.
  const order = await preview(page).evaluate((root) => [...root.children].map((child) => (child.classList.contains("schema-diagram") ? "diagram" : child.tagName.toLowerCase())));
  expect(order).toEqual(["h1", "pre", "diagram", "p"]);
  // No error, and none of the generated text left on the page as text.
  await expect(preview(page).locator("pre.mermaid")).toHaveCount(0);
  expect(await preview(page).evaluate((root) => (root as HTMLElement).innerText.includes("erDiagram"))).toBe(false);
});

test("every cardinality, a table that references itself and a table defined elsewhere all draw", async ({ page }) => {
  const sql = [
    "CREATE TABLE people (id bigint PRIMARY KEY, boss_id bigint REFERENCES people (id));",
    "CREATE TABLE passports (person_id bigint NOT NULL UNIQUE REFERENCES people (id), number text);",
    "CREATE TABLE desks (id bigint PRIMARY KEY, person_id bigint UNIQUE REFERENCES people);",
    "CREATE TABLE members (team_id bigint, person_id bigint, PRIMARY KEY (team_id, person_id), FOREIGN KEY (team_id) REFERENCES teams (id), FOREIGN KEY (person_id) REFERENCES people (id));",
  ].join("\n");
  await open(page, fence(sql));
  await expect(diagrams(page).locator("svg")).toHaveCount(1, { timeout: 10000 });
  const words = await drawn(page);
  for (const word of ["people", "passports", "desks", "members", "teams", "boss_id", "team_id"]) expect(words, word).toContain(word);
});

test("names with blanks, a column called pk, types of several words and odd characters all draw", async ({ page }) => {
  const sql = [
    'CREATE TABLE "order items" (',
    '  "line no" integer,',
    "  pk integer,",
    "  fk integer,",
    "  uk integer,",
    "  seen timestamp with time zone,",
    "  price double precision NOT NULL,",
    "  tags text[]",
    ");",
    'ALTER TABLE "order items" ADD COLUMN order_id uuid NOT NULL;',
    'ALTER TABLE "order items" ADD CONSTRAINT fk_items FOREIGN KEY (order_id, pk) REFERENCES public.orders (id, n);',
    "CREATE TABLE orders (id uuid, n integer, UNIQUE (id, n));",
    'CREATE TABLE "50% off" ("a`b" int, "say ""hi""" text REFERENCES "back\\slash");',
    "CREATE TABLE one (many int, zero int);",
    "CREATE TABLE empty ();",
    'CREATE TABLE "<img src=x onerror=window.__pwned=1>" ("<svg onload=window.__pwned=1>" int);',
  ].join("\n");
  await open(page, fence(sql));
  await expect(diagrams(page).locator("svg")).toHaveCount(1, { timeout: 10000 });
  const words = await drawn(page);
  for (const word of ["order items", "line no", "timestamp with time zone", "double precision", "text[]", "order_id, pk", "50% off", "back\\slash", "a`b", 'say "hi"', "empty", "one", "many"]) expect(words, word).toContain(word);
  // A name that is markup is drawn as its own characters, and is no element. Nothing in the diagram can run.
  expect(words).toContain("<img src=x onerror=window.__pwned=1>");
  expect(words).toContain("<svg onload=window.__pwned=1>");
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
  expect(await diagrams(page).evaluate((diagram) => [...diagram.querySelectorAll("svg *")].filter((node) => ["img", "script", "iframe", "svg", "b"].includes(node.tagName.toLowerCase()) || [...node.attributes].some(({ name }) => /^on/i.test(name))).length)).toBe(0);
});

test("a block with no table has no diagram, each block with one has its own, and an edit redraws only what it changed", async ({ page }) => {
  await open(page, fence("SELECT * FROM users;") + "\n" + fence("CREATE TABLE a (id int);") + "\n" + fence("CREATE TABLE b (id int);"), "split");
  await expect(diagrams(page).locator("svg")).toHaveCount(2, { timeout: 10000 });
  expect(await drawn(page, 0)).toContain("a");
  expect(await drawn(page, 1)).toContain("b");
  await page.evaluate(() => {
    (window as unknown as { keptDiagram: Element | null }).keptDiagram = document.querySelector("article.preview .schema-diagram svg");
  });
  // The caret is at the note's end, inside the last block's closing fence line, so the new table goes before it.
  await page.locator(".cm-content").focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("End");
  await page.keyboard.type("\nCREATE TABLE cities (id int);");
  await expect.poll(async () => drawn(page, 1), { timeout: 10000 }).toContain("cities");
  // The first block was not touched, so its drawn diagram is the same element as before.
  expect(await page.evaluate(() => (window as unknown as { keptDiagram: Element | null }).keptDiagram === document.querySelector("article.preview .schema-diagram svg"))).toBe(true);
});

test("the generated text is never shown as text, drawn or not", async ({ page }) => {
  await open(page, fence("CREATE TABLE a (id int);"));
  await expect(diagrams(page).locator("svg")).toHaveCount(1, { timeout: 10000 });
  // What a block looks like before Mermaid has drawn it, and after Mermaid has refused it.
  const shown = await preview(page).evaluate((root) => {
    const waiting = document.createElement("pre");
    waiting.className = "mermaid schema-diagram";
    waiting.textContent = "erDiagram";
    const failed = waiting.cloneNode(true) as HTMLElement;
    failed.dataset.error = "Parse error";
    root.append(waiting, failed);
    return [getComputedStyle(waiting).display, getComputedStyle(failed).display];
  });
  expect(shown).toEqual(["none", "none"]);
});

test("a copied or exported note carries the drawn diagram and not its source", async ({ page }) => {
  await open(page, fence(shop));
  const rendered = (await receive(page, { type: "renderHTML" })) as { html: string };
  expect(rendered.html).toContain('class="mermaid-diagram schema-diagram"');
  expect(rendered.html).toContain("<svg");
  expect(rendered.html).not.toContain('<pre class="mermaid schema-diagram"');
});
