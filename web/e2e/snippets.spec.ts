import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M18.2: the snippet engine. In a ```sql block, Tab after a built-in snippet's trigger puts the
// snippet in, and Tab, Shift-Tab and Esc then work on its fields.

const fence = (inside: string): string => `\`\`\`sql\n${inside}\n\`\`\``;

/** Opens a note that is one sql block, with the caret at the end of `inside`, and gives a reader of the note's text. */
async function open(page: Page, inside = "", readOnly?: string): Promise<() => Promise<string>> {
  await openEditorPage(page);
  const text = fence(inside);
  const caret = "```sql\n".length + inside.length;
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 1, text, profile: "all", selection: { anchor: caret, head: caret }, ...(readOnly ? { readOnly } : {}) });
  await page.locator(".cm-content").focus();
  await page.evaluate(() =>
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") (window as unknown as { escapeTaken: boolean }).escapeTaken = event.defaultPrevented;
    }),
  );
  let last = text;
  // A flush answers with the text only when it changed since the last one.
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

const selected = (page: Page) => page.evaluate(() => getSelection()?.toString() ?? "");
const choices = (page: Page) => page.locator(".cm-tooltip-autocomplete li .cm-completionLabel");
const escapeTaken = (page: Page) => page.evaluate(() => (window as unknown as { escapeTaken?: boolean }).escapeTaken);

test("Tab after a trigger puts the snippet in, and Tab and Shift-Tab step through its fields", async ({ page }) => {
  const text = await open(page);
  await page.keyboard.type("idx");
  expect(await text()).toBe(fence("idx"));
  await page.keyboard.press("Tab");
  expect(await text()).toBe(fence("CREATE INDEX idx_table_column ON table (column);"));
  expect(await selected(page)).toBe("table");
  await page.keyboard.type("users");
  expect(await text()).toBe(fence("CREATE INDEX idx_users_column ON users (column);"));
  await page.keyboard.press("Tab");
  expect(await selected(page)).toBe("column");
  expect(await text()).toBe(fence("CREATE INDEX idx_users_column ON users (column);"));
  await page.keyboard.type("email");
  expect(await text()).toBe(fence("CREATE INDEX idx_users_email ON users (email);"));
  await page.keyboard.press("Shift+Tab");
  expect(await selected(page)).toBe("users");
  await page.keyboard.press("Shift+Tab");
  expect(await selected(page)).toBe("users");
  await page.keyboard.press("Tab");
  expect(await selected(page)).toBe("email");
  await page.keyboard.press("Tab");
  expect(await selected(page)).toBe("");
  await page.keyboard.type(" -- by email");
  expect(await text()).toBe(fence("CREATE INDEX idx_users_email ON users (email); -- by email"));
  // The last stop ended the snippet, so Tab is back to typing a tab.
  await page.keyboard.press("Tab");
  expect(await text()).toBe(fence("CREATE INDEX idx_users_email ON users (email); -- by email\t"));
  await expect(page.locator(".cm-content")).toBeFocused();
});

test("the fields show a fill while the snippet is live, and none after it ends", async ({ page }) => {
  await open(page, "idx");
  await page.keyboard.press("Tab");
  await expect(page.locator(".cm-snippet-field")).toHaveText(["table", "column", "table", "column"]);
  const fills = await page.locator(".cm-snippet-field").evaluateAll((fields) => fields.map((field) => getComputedStyle(field).backgroundColor));
  expect(fills).toEqual(["rgba(0, 0, 0, 0.08)", "rgba(0, 0, 0, 0.08)", "rgba(0, 0, 0, 0.08)", "rgba(0, 0, 0, 0.08)"]);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.locator(".cm-snippet-field")).toHaveCount(0);
});

test("a field's choices open as a list, and Enter puts the chosen one in", async ({ page }) => {
  const text = await open(page, "table");
  await page.keyboard.press("Tab");
  expect(await text()).toBe(fence("CREATE TABLE name (\n  id bigint NOT NULL,\n  \n  CONSTRAINT pk_name PRIMARY KEY (id)\n);"));
  await expect(choices(page)).toHaveCount(0);
  await page.keyboard.type("orders");
  await page.keyboard.press("Tab");
  await page.keyboard.type("order_id");
  expect(await text()).toBe(fence("CREATE TABLE orders (\n  order_id bigint NOT NULL,\n  \n  CONSTRAINT pk_orders PRIMARY KEY (order_id)\n);"));
  await page.keyboard.press("Tab");
  await expect(choices(page)).toHaveText(["bigint", "uuid", "integer", "text"]);
  expect(await selected(page)).toBe("bigint");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(choices(page)).toHaveCount(0);
  expect(await text()).toBe(fence("CREATE TABLE orders (\n  order_id uuid NOT NULL,\n  \n  CONSTRAINT pk_orders PRIMARY KEY (order_id)\n);"));
  await page.keyboard.press("Tab");
  await page.keyboard.type("total numeric,");
  expect(await text()).toBe(fence("CREATE TABLE orders (\n  order_id uuid NOT NULL,\n  total numeric,\n  CONSTRAINT pk_orders PRIMARY KEY (order_id)\n);"));
});

test("typing in a field with choices narrows the list to those that start with it", async ({ page }) => {
  const text = await open(page, "fk");
  await page.keyboard.press("Tab");
  for (let step = 0; step < 4; step += 1) await page.keyboard.press("Tab");
  await expect(choices(page)).toHaveText(["NO ACTION", "CASCADE", "SET NULL", "RESTRICT"]);
  await page.keyboard.type("ca");
  await expect(choices(page)).toHaveText(["CASCADE"]);
  await page.keyboard.press("Enter");
  expect(await text()).toBe(fence("CONSTRAINT fk_table_column FOREIGN KEY (column) REFERENCES other (id) ON DELETE CASCADE"));
});

test("Esc closes a list of choices first, then ends the snippet, and the page keeps the key both times", async ({ page }) => {
  const text = await open(page, "fk");
  await page.keyboard.press("Tab");
  for (let step = 0; step < 4; step += 1) await page.keyboard.press("Tab");
  await expect(choices(page)).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(choices(page)).toHaveCount(0);
  expect(await escapeTaken(page)).toBe(true);
  // The snippet is still live, so Shift-Tab steps back a field.
  await page.keyboard.press("Shift+Tab");
  expect(await selected(page)).toBe("id");
  await page.evaluate(() => Object.assign(window, { escapeTaken: undefined }));
  await page.keyboard.press("Escape");
  expect(await escapeTaken(page)).toBe(true);
  await expect(page.locator(".cm-snippet-field")).toHaveCount(0);
  // Tab now types a tab over the selection, and no other field follows.
  await page.keyboard.press("Tab");
  expect(await text()).toBe(fence("CONSTRAINT fk_table_column FOREIGN KEY (column) REFERENCES other (\t) ON DELETE NO ACTION"));
  // With no snippet and no list, Esc is native's again.
  await page.evaluate(() => Object.assign(window, { escapeTaken: undefined }));
  await page.keyboard.press("Escape");
  expect(await escapeTaken(page)).toBe(false);
});

test("Esc ends the snippet, so typing in a linked field no longer writes its copies", async ({ page }) => {
  const text = await open(page, "idx");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await page.keyboard.type("users");
  expect(await text()).toBe(fence("CREATE INDEX idx_users_column ON table (column);"));
});

test("one ⌘Z takes the whole snippet out and puts the trigger back", async ({ page }) => {
  const text = await open(page);
  await page.keyboard.type("table");
  await page.keyboard.press("Tab");
  expect(await text()).toBe(fence("CREATE TABLE name (\n  id bigint NOT NULL,\n  \n  CONSTRAINT pk_name PRIMARY KEY (id)\n);"));
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(fence("table"));
  await expect(page.locator(".cm-snippet-field")).toHaveCount(0);
  // The trigger is whole again, so Tab expands it again.
  await page.keyboard.press("Tab");
  expect(await text()).toBe(fence("CREATE TABLE name (\n  id bigint NOT NULL,\n  \n  CONSTRAINT pk_name PRIMARY KEY (id)\n);"));
});

test("⌘Z after typing in a linked field takes the typing back in every copy and leaves the snippet live", async ({ page }) => {
  const text = await open(page, "idx");
  await page.keyboard.press("Tab");
  await page.keyboard.type("users");
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(fence("CREATE INDEX idx_table_column ON table (column);"));
  await page.keyboard.press("Tab");
  expect(await selected(page)).toBe("column");
});

test("a snippet's later lines keep the indent of the line its trigger was on", async ({ page }) => {
  const text = await open(page, "CREATE TABLE users (\n  id bigint,\n  audit");
  await page.keyboard.press("Tab");
  expect(await text()).toBe(
    fence("CREATE TABLE users (\n  id bigint,\n  created_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,\n  updated_at timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP"),
  );
});

test("outside a sql block a trigger is a word, and Tab does what it did", async ({ page }) => {
  await openEditorPage(page);
  const text = "- a\n- idx";
  await receive(page, { type: "openDocument", id: "List.md", epoch: 1, text, profile: "all", selection: { anchor: text.length, head: text.length } });
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Tab");
  expect(((await receive(page, { type: "flush" })) as { text: string }).text).toBe("- a\n  - idx");
});

test("a read-only note expands nothing", async ({ page }) => {
  const text = await open(page, "idx", "Locked in Finder");
  await page.keyboard.press("Tab");
  expect(await text()).toBe(fence("idx"));
  await expect(page.locator(".cm-snippet-field")).toHaveCount(0);
});
