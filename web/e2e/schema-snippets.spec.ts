import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M21.4: the sql snippets name each constraint and index by the convention in .margin/schema.json,
// a foreign key offers the note's tables and their columns, each group of columns in the settings
// is a snippet, and four templates for a schema join the built-in ones.

const fence = (inside: string): string => "```sql\n" + inside;

/** Opens a sql block that holds `inside` with the caret at its end, after sending any settings, and gives a reader of the note's text. */
async function open(page: Page, inside: string, settings?: unknown): Promise<() => Promise<string>> {
  const text = fence(inside);
  await openEditorPage(page);
  if (settings !== undefined) await receive(page, { type: "schemaConfig", text: JSON.stringify(settings) });
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 1, text, profile: "all", selection: { anchor: text.length, head: text.length } });
  await page.locator(".cm-content").focus();
  let last = text;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

const choices = (page: Page) => page.locator(".cm-tooltip-autocomplete li .cm-completionLabel");
const selected = (page: Page) => page.evaluate(() => getSelection()?.toString() ?? "");

const byDefault: readonly (readonly [string, string])[] = [
  ["table", "CREATE TABLE name (\n  id bigint NOT NULL,\n  \n  CONSTRAINT pk_name PRIMARY KEY (id)\n);"],
  ["pk", "CONSTRAINT pk_table PRIMARY KEY (id)"],
  ["fk", "CONSTRAINT fk_table_column FOREIGN KEY (column) REFERENCES other (id) ON DELETE NO ACTION"],
  ["uq", "CONSTRAINT uq_table_column UNIQUE (column)"],
  ["check", "CONSTRAINT ck_table_rule CHECK (condition)"],
  ["idx", "CREATE INDEX idx_table_column ON table (column);"],
  ["audit", "created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,\nupdated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP"],
];

for (const [trigger, text] of byDefault) {
  test(`Tab after ${trigger} puts in its snippet, named by the default convention`, async ({ page }) => {
    const read = await open(page, trigger);
    await page.keyboard.press("Tab");
    expect(await read()).toBe(fence(text));
  });
}

const settings = {
  version: 1,
  naming: { pk: "{table}_pkey", fk: "{table}_{column}_fkey", index: "{column}_on_{table}" },
  groups: { soft_delete: ["deleted_at timestamptz", "deleted_by bigint"] },
};

test("a convention from the settings names the key, and the name follows the table as it is typed", async ({ page }) => {
  const read = await open(page, "pk", settings);
  await page.keyboard.press("Tab");
  expect(await read()).toBe(fence("CONSTRAINT table_pkey PRIMARY KEY (id)"));
  expect(await selected(page)).toBe("table");
  await page.keyboard.type("orders");
  expect(await read()).toBe(fence("CONSTRAINT orders_pkey PRIMARY KEY (id)"));
});

test("Tab still goes table, then column, when the pattern writes the column first", async ({ page }) => {
  const read = await open(page, "idx", settings);
  await page.keyboard.press("Tab");
  expect(await read()).toBe(fence("CREATE INDEX column_on_table ON table (column);"));
  expect(await selected(page)).toBe("table");
  await page.keyboard.type("orders");
  await page.keyboard.press("Tab");
  expect(await selected(page)).toBe("column");
  await page.keyboard.type("placed");
  expect(await read()).toBe(fence("CREATE INDEX placed_on_orders ON orders (placed);"));
});

test("a group of columns from the settings is a snippet under its own name, beside the built-in audit", async ({ page }) => {
  const read = await open(page, "soft_delete", settings);
  await page.keyboard.press("Tab");
  expect(await read()).toBe(fence("deleted_at timestamptz,\ndeleted_by bigint"));
  const audit = await open(page, "audit", settings);
  await page.keyboard.press("Tab");
  expect(await audit()).toBe(fence("created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,\nupdated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP"));
});

test("a foreign key offers the note's tables, then their columns with each key first", async ({ page }) => {
  const schema = "CREATE TABLE users (id uuid PRIMARY KEY, email text);\nCREATE TABLE teams (name text, slug text PRIMARY KEY);\n";
  const read = await open(page, `${schema}fk`);
  await page.keyboard.press("Tab");
  await page.keyboard.type("members");
  await page.keyboard.press("Tab");
  await page.keyboard.type("team");
  await page.keyboard.press("Tab");
  await expect(choices(page)).toHaveText(["users", "teams"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(choices(page)).toHaveText(["id", "slug", "email", "name"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  expect(await read()).toBe(fence(`${schema}CONSTRAINT fk_members_team FOREIGN KEY (team) REFERENCES teams (slug) ON DELETE NO ACTION`));
});

test("a file that cannot be used leaves the default names in place", async ({ page }) => {
  const read = await open(page, "pk", { version: 1, naming: { pk: "pk {table}" } });
  await page.keyboard.press("Tab");
  expect(await read()).toBe(fence("CONSTRAINT pk_table PRIMARY KEY (id)"));
});

test("the Schema template goes in from the slash list with its table's name linked to its key", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Shop.md", epoch: 1, text: "", profile: "all" });
  await page.locator(".cm-content").focus();
  await page.keyboard.type("/schema");
  await expect(choices(page)).toHaveText(["Schema"]);
  await page.keyboard.press("Enter");
  await page.keyboard.type("Orders and what was paid.");
  await page.keyboard.press("Tab");
  await page.keyboard.type("orders");
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  expect(flushed?.text).toBe("# Shop\n\nOrders and what was paid.\n\n```sql\nCREATE TABLE orders (\n  id bigint NOT NULL,\n  \n  CONSTRAINT pk_orders PRIMARY KEY (id)\n);\n```\n");
});
