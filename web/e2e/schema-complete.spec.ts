import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M21.1: in a sql block the completion list offers the note's tables after REFERENCES, the
// referenced table's columns inside the parentheses, the dialect's types after a column's name,
// and a column's options after its type. Each test types as a user would and reads the note.

const head = "---\nsql: postgresql 16\n---\n\n```sql\nCREATE TABLE users (\n  id uuid PRIMARY KEY,\n  email text NOT NULL\n);\nCREATE TABLE teams (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE orders (\n  ";
const tail = "\n);\n```\n";

/** Opens a schema note with the caret at the start of the one column line of `orders`, after `column`. */
async function openAt(page: Page, column: string, text = `${head}${column}${tail}`, caret = head.length + column.length): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 1, text, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

async function noteText(page: Page): Promise<string | undefined> {
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  return flushed?.text;
}

const list = (page: Page) => page.locator(".cm-tooltip-autocomplete");

test("a foreign key is completed from REFERENCES u to REFERENCES users (id)", async ({ page }) => {
  await openAt(page, "user_id uuid ");
  await page.keyboard.type("REFERENCES u");
  await expect(list(page).locator("li")).toHaveText(["users(id)"]);
  await page.keyboard.press("Enter");
  await expect(list(page)).toBeHidden();
  expect(await noteText(page)).toBe(`${head}user_id uuid REFERENCES users (id)${tail}`);
});

test("after REFERENCES and a space the tables are listed at once, and typing narrows them", async ({ page }) => {
  await openAt(page, "team_id bigint REFERENCES");
  await page.keyboard.type(" ");
  await expect(list(page).locator("li").first()).toHaveText("users(id)");
  await page.keyboard.type("te");
  await expect(list(page).locator("li")).toHaveText(["teams(id)"]);
  await page.keyboard.press("Enter");
  expect(await noteText(page)).toBe(`${head}team_id bigint REFERENCES teams (id)${tail}`);
});

test("inside the parentheses the referenced table's columns are listed with their types", async ({ page }) => {
  await openAt(page, "owner text REFERENCES users (");
  await page.keyboard.type("e");
  await expect(list(page).locator("li")).toHaveText(["emailtext"]);
  await page.keyboard.press("Enter");
  await page.keyboard.type(")");
  expect(await noteText(page)).toBe(`${head}owner text REFERENCES users (email)${tail}`);
});

test("a type is offered once a letter of it is typed, and a type of two words goes in whole", async ({ page }) => {
  await openAt(page, "total");
  await page.keyboard.type(" ");
  // The list takes a tenth of a second to open after a key, so a check made at once would pass on nothing.
  await page.waitForTimeout(400);
  await expect(list(page)).toBeHidden();
  await page.keyboard.type("doub");
  await expect(list(page).locator("li")).toHaveText(["double precision"]);
  await page.keyboard.press("Enter");
  expect(await noteText(page)).toBe(`${head}total double precision${tail}`);
});

test("a column's options follow its type, and Enter after a word typed out in full is a new line", async ({ page }) => {
  await openAt(page, "id uuid ");
  await page.keyboard.type("no");
  await expect(list(page).locator("li").first()).toHaveText("NOT NULL");
  await page.keyboard.press("Enter");
  expect(await noteText(page)).toBe(`${head}id uuid NOT NULL${tail}`);
  await page.keyboard.type(",");
  await page.keyboard.press("Enter");
  await page.keyboard.type("n te");
  await expect(list(page).locator("li").first()).toHaveText("text");
  await page.keyboard.type("xt");
  await page.waitForTimeout(400);
  await expect(list(page)).toBeHidden();
  await page.keyboard.press("Enter");
  expect(await noteText(page)).toBe(`${head}id uuid NOT NULL,\n  n text\n  ${tail}`);
});

test("a snippet field's own choices are the whole list, and the schema's types take over once none of them match", async ({ page }) => {
  const text = "```sql\ntable";
  await openAt(page, "", text, text.length);
  await page.keyboard.press("Tab");
  await page.keyboard.type("orders");
  await page.keyboard.press("Tab");
  await page.keyboard.type("order_id");
  await page.keyboard.press("Tab");
  const labels = list(page).locator("li .cm-completionLabel");
  await expect(labels).toHaveText(["bigint", "uuid", "integer", "text"]);
  await page.keyboard.type("times");
  await expect(labels).toHaveText(["timestamp", "timestamp with time zone", "timestamp without time zone", "timestamptz"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  expect(await noteText(page)).toBe("```sql\nCREATE TABLE orders (\n  order_id timestamptz NOT NULL,\n  \n  CONSTRAINT pk_orders PRIMARY KEY (order_id)\n);");
});

test("Esc closes the list and keeps what was typed", async ({ page }) => {
  await openAt(page, "user_id uuid ");
  await page.keyboard.type("REFERENCES u");
  await expect(list(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list(page)).toBeHidden();
  expect(await noteText(page)).toBe(`${head}user_id uuid REFERENCES u${tail}`);
});

test("no schema list opens in prose or in a block of another language", async ({ page }) => {
  const prose = `${head}id uuid${tail}\nuser_id uuid `;
  await openAt(page, "", prose, prose.length);
  await page.keyboard.type("REFERENCES u");
  await page.waitForTimeout(400);
  await expect(list(page)).toBeHidden();
  const other = "```js\nCREATE TABLE users (id uuid PRIMARY KEY);\nx uuid \n```\n";
  await openAt(page, "", other, other.indexOf("x uuid ") + 7);
  await page.keyboard.type("REFERENCES u");
  await page.waitForTimeout(400);
  await expect(list(page)).toBeHidden();
});
