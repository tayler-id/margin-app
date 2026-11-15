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
  // The diagram sits between its block and what follows the block, and the block's own row of language and Copy (M24.31) sits above it.
  const order = await preview(page).evaluate((root) => [...root.children].map((child) => (child.classList.contains("schema-diagram") ? "diagram" : child.classList.contains("code-bar") ? "code-bar" : child.tagName.toLowerCase())));
  expect(order).toEqual(["h1", "code-bar", "pre", "diagram", "p"]);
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

// M22.2: a click on an entity puts the caret on its table's name where the table is defined.

const twoBlocks = "# Shop\n\n" + fence('CREATE TABLE users (id uuid PRIMARY KEY);\nCREATE TABLE "order items" (user_id uuid REFERENCES users, team_id int REFERENCES public.teams, tag int REFERENCES nowhere);') + "\nTeams come later.\n\n" + fence("CREATE TABLE teams (id int PRIMARY KEY);") + "\nThe end.\n";

/** The note's text after typing one X at the caret, which shows where the caret is. A note that did not change says so, and matches nothing. */
async function marked(page: Page): Promise<string> {
  await page.keyboard.type("X");
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  return flushed?.text ?? "the note did not change, so the keys did not reach the editor";
}

const entityOf = (page: Page, name: string, at = 0) => diagrams(page).nth(at).locator(`[data-entity="${name}"]`);

test("every table Mermaid draws has a group Margin can tell is its entity", async ({ page }) => {
  await open(page, twoBlocks, "split");
  await expect(diagrams(page).locator("svg")).toHaveCount(2, { timeout: 10000 });
  const named = (at: number) => diagrams(page).nth(at).evaluate((diagram) => [...diagram.querySelectorAll("[data-entity]")].map((node) => node.getAttribute("data-entity")));
  // The block's tables in order, then the ones it only references. If Mermaid draws entities some other way, this is empty.
  expect(await named(0)).toEqual(["users", "order items", "public.teams", "nowhere"]);
  expect(await named(1)).toEqual(["teams"]);
  expect(await entityOf(page, "users").evaluate((node) => getComputedStyle(node).cursor)).toBe("pointer");
});

test("a click on an entity puts the caret on its table's name, in this block or in the one that defines it", async ({ page }) => {
  await open(page, twoBlocks, "split");
  await expect(diagrams(page).locator("svg")).toHaveCount(2, { timeout: 10000 });
  await entityOf(page, "order items").click();
  expect(await marked(page)).toBe(twoBlocks.replace('TABLE "order items"', 'TABLE X"order items"'));
  // public.teams is drawn from the reference, and teams is defined in the second block.
  await open(page, twoBlocks, "split");
  await expect(diagrams(page).locator("svg")).toHaveCount(2, { timeout: 10000 });
  await entityOf(page, "public.teams").click();
  expect(await marked(page)).toBe(twoBlocks.replace("CREATE TABLE teams", "CREATE TABLE Xteams"));
});

test("an entity for a table the note never defines goes nowhere, and neither does a click on a line of the diagram", async ({ page }) => {
  await open(page, twoBlocks, "split");
  await expect(diagrams(page).locator("svg")).toHaveCount(2, { timeout: 10000 });
  await entityOf(page, "nowhere").click();
  await diagrams(page).first().locator(".edgeLabel").first().click();
  // The caret is where the note opened with it, at its end. The editor is given focus the way
  // native gives it, since a click in the preview took the page's selection with it.
  await receive(page, { type: "runCommand", name: "focus" });
  expect(await marked(page)).toBe(twoBlocks + "X");
});

test("in preview mode the click moves the caret all the same, and brings the table's block into view", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 420 });
  const filler = Array.from({ length: 30 }, (_, at) => `Line ${at + 1} of filler.\n`).join("\n");
  const text = fence("CREATE TABLE teams (id int PRIMARY KEY);") + "\n" + filler + "\n" + fence("CREATE TABLE members (team_id int REFERENCES teams);");
  await open(page, text, "preview");
  await expect(diagrams(page).locator("svg")).toHaveCount(2, { timeout: 10000 });
  const members = diagrams(page).nth(1);
  await members.scrollIntoViewIfNeeded();
  const before = await preview(page).evaluate((root) => root.scrollTop);
  expect(before).toBeGreaterThan(200);
  await members.locator('[data-entity="teams"]').click();
  // The table's line is the second of the note, a few dozen points down, and the click was hundreds below it.
  await expect.poll(async () => preview(page).evaluate((root) => root.scrollTop)).toBeLessThan(100);
  await receive(page, { type: "setMode", mode: "edit" });
  await receive(page, { type: "runCommand", name: "focus" });
  expect(await marked(page)).toBe(text.replace("CREATE TABLE teams", "CREATE TABLE Xteams"));
});

test("a schema past the size Mermaid draws gets one quiet line in place of a diagram, and Mermaid's own error box never shows (M22.F1)", async ({ page }) => {
  // 1,200 tables come to about 85,000 characters of diagram text, and Mermaid's limit is 50,000.
  const large = Array.from({ length: 1200 }, (_, at) => `CREATE TABLE t${at} (id int PRIMARY KEY, name text, made timestamptz, parent_id int);`).join("\n");
  await open(page, fence(large) + "\nBetween the two.\n\n" + fence("CREATE TABLE small (id int);"));
  // The small block after it is drawn, so the page has been through both.
  await expect(diagrams(page).locator("svg")).toHaveCount(1, { timeout: 15000 });
  expect(await drawn(page)).toContain("small");
  await expect(preview(page).locator(".schema-diagram-note")).toHaveText(["This schema is too large to draw as a diagram."]);
  expect(await preview(page).evaluate((root) => root.textContent ?? "")).not.toContain("Maximum text size");
});
