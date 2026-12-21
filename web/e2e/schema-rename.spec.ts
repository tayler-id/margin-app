import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M22.5: Rename Table or Column… asks for the new name of the name the caret is on, sends native
// the rename, and makes the open note's edits in one undo step. Native here is a stand-in that
// asks the page's own planner over the open note and the notes the test gives it, as native does
// with the notes it read, and answers the open note's share.

const fence = (sql: string): string => "```sql\n" + sql + "\n```\n";
const shop =
  "# Shop\n\nThe users table holds people.\n\n" +
  fence("CREATE TABLE users (\n  id uuid PRIMARY KEY,\n  email text UNIQUE\n);\nCREATE TABLE orders (\n  id uuid PRIMARY KEY,\n  user_id uuid REFERENCES users (id)\n);\nCREATE INDEX idx_users_email ON users (email);");
const reports = "Reports read users.\n\n" + fence("CREATE TABLE logins (user_id uuid REFERENCES public.users (id));");

interface Plan {
  edits: { id: string; changes: { from: number; to: number; insert: string }[]; count: number }[];
}

async function open(page: Page, text: string, caret: number, options: Parameters<typeof openEditorPage>[1] = {}): Promise<void> {
  await openEditorPage(page, options);
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 1, text, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

const rename = (page: Page) => receive(page, { type: "runCommand", name: "schema.rename" });
/** The note as the editor holds it: what a flush answers, or the text last known when nothing changed since. */
function reader(page: Page, opened: string): () => Promise<string> {
  let last = opened;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}
const requests = async (page: Page) => (await sent(page)).filter((message) => (message as { type: string }).type === "renameSchemaName");
const planned = (page: Page) => page.evaluate(() => (window as unknown as { __planned: Plan[] }).__planned);
const field = (page: Page) => page.locator(".palette-input");
const toast = (page: Page) => page.locator(".toast");

test("on a table's name it asks with the old name filled in, sends the rename, and one ⌘Z takes back the edits native answers", async ({ page }) => {
  await open(page, shop, shop.indexOf("users (\n") + 2, { renameNotes: [{ id: "Reports.md", text: reports }] });
  const note = reader(page, shop);
  await rename(page);
  await expect(page.locator(".palette-question")).toHaveText("Rename table");
  await expect(field(page)).toHaveValue("users");
  await expect(field(page)).toHaveAttribute("aria-label", "New name for the table users");
  // One hairline around the question: the field's own rule would double the palette's edge. The kicker starts where the field's text does.
  expect(await field(page).evaluate((node) => getComputedStyle(node).borderBottomWidth)).toBe("0px");
  expect(await page.locator(".palette-question").evaluate((node) => getComputedStyle(node).paddingLeft)).toBe("14px");
  expect(await field(page).evaluate((node) => getComputedStyle(node).paddingLeft)).toBe("14px");
  // The old name is selected, so typing replaces it.
  await page.keyboard.type("people");
  await page.keyboard.press("Enter");
  expect(await requests(page)).toEqual([{ type: "renameSchemaName", id: "Schema.md", epoch: 1, text: shop, kind: "table", table: "users", from: "users", to: "people" }]);
  const renamed = shop.replace("CREATE TABLE users", "CREATE TABLE people").replace("REFERENCES users (id)", "REFERENCES people (id)").replace("ON users (email)", "ON people (email)");
  await expect.poll(() => note()).toBe(renamed);
  // What native would write in the other note, from the same plan.
  expect((await planned(page)).map(({ edits }) => edits.map(({ id, count }) => [id, count]))).toEqual([
    [
      ["Schema.md", 3],
      ["Reports.md", 1],
    ],
  ]);
  await expect(page.locator(".cm-content")).toBeFocused();
  await page.keyboard.press("Meta+z");
  expect(await note()).toBe(shop);
});

test("on a column's name in a reference it renames that table's column, and writes a name with a blank in quotes", async ({ page }) => {
  await open(page, shop, shop.indexOf("users (id)") + "users (i".length);
  const note = reader(page, shop);
  await rename(page);
  await expect(page.locator(".palette-question")).toHaveText("Rename column");
  await expect(field(page)).toHaveValue("id");
  await expect(field(page)).toHaveAttribute("aria-label", "New name for the column users.id");
  await page.keyboard.type("user key");
  await page.keyboard.press("Enter");
  expect(await requests(page)).toEqual([{ type: "renameSchemaName", id: "Schema.md", epoch: 1, text: shop, kind: "column", table: "users", from: "id", to: "user key" }]);
  // orders.id is another table's column and stays.
  await expect.poll(() => note()).toBe(shop.replace("users (\n  id uuid", 'users (\n  "user key" uuid').replace("REFERENCES users (id)", 'REFERENCES users ("user key")'));
});

test("a name written with a schema or in quotes is sent as its definition writes it, and the field holds the name alone", async ({ page }) => {
  const text = fence('CREATE TABLE app."Order Items" (id integer);\nCREATE INDEX i ON app."Order Items" (id);');
  await open(page, text, text.indexOf("Order") + 2);
  const note = reader(page, text);
  await rename(page);
  await expect(field(page)).toHaveValue('"Order Items"');
  await field(page).fill("lines");
  await page.keyboard.press("Enter");
  expect(await requests(page)).toEqual([{ type: "renameSchemaName", id: "Schema.md", epoch: 1, text, kind: "table", table: 'app."Order Items"', from: 'app."Order Items"', to: "lines" }]);
  await expect.poll(() => note()).toBe(fence("CREATE TABLE app.lines (id integer);\nCREATE INDEX i ON app.lines (id);"));
});

test("off a name it says where to put the caret, and Esc, the same name or a name already taken sends nothing", async ({ page }) => {
  await open(page, shop, shop.indexOf("The users table"));
  const note = reader(page, shop);
  await rename(page);
  await expect(toast(page)).toHaveText("Put the caret on a table's or a column's name in a sql block.");
  await expect(field(page)).toHaveCount(0);

  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 1, text: shop, profile: "all", selection: { anchor: shop.indexOf("users (\n"), head: shop.indexOf("users (\n") } });
  await rename(page);
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveCount(0);
  // The name as it stood is no rename and no collision, so nothing is said.
  await rename(page);
  await page.keyboard.press("Enter");
  await expect(field(page)).toHaveCount(0);
  expect((await toast(page).allTextContents()).join(" ")).not.toContain("already has");
  await rename(page);
  await field(page).fill("Orders");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toHaveText("This note already has a table named orders.");

  const email = shop.indexOf("email text");
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 1, text: shop, profile: "all", selection: { anchor: email, head: email } });
  await rename(page);
  await field(page).fill("id");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toHaveText("users already has a column named id.");
  expect(await requests(page)).toEqual([]);
  expect(await note()).toBe(shop);
});

test("the same name spelled another way, such as USERS for users, respells every use and is no collision", async ({ page }) => {
  await open(page, shop, shop.indexOf("users (\n"));
  const note = reader(page, shop);
  await rename(page);
  await field(page).fill("USERS");
  await page.keyboard.press("Enter");
  expect(await requests(page)).toEqual([{ type: "renameSchemaName", id: "Schema.md", epoch: 1, text: shop, kind: "table", table: "users", from: "users", to: "USERS" }]);
  const respelled = shop.replace("CREATE TABLE users", "CREATE TABLE USERS").replace("REFERENCES users (id)", "REFERENCES USERS (id)").replace("ON users (email)", "ON USERS (email)");
  await expect.poll(() => note()).toBe(respelled);
  expect((await toast(page).allTextContents()).join(" ")).not.toContain("already has");
  // A column takes its own name in other letters too.
  const email = respelled.indexOf("email text");
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 2, text: respelled, profile: "all", selection: { anchor: email, head: email } });
  await rename(page);
  await field(page).fill("Email");
  await page.keyboard.press("Enter");
  expect((await requests(page)).at(-1)).toEqual({ type: "renameSchemaName", id: "Schema.md", epoch: 2, text: respelled, kind: "column", table: "USERS", from: "email", to: "Email" });
  expect((await toast(page).allTextContents()).join(" ")).not.toContain("already has");
});

test("a name another table of the same schema has is refused, and the same name in another schema is not", async ({ page }) => {
  const text = fence("CREATE TABLE app.users (id int);\nCREATE TABLE app.orders (id int);\nCREATE TABLE members (id int);");
  await open(page, text, text.indexOf("users"));
  const note = reader(page, text);
  await rename(page);
  await field(page).fill("Orders");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toHaveText("This note already has a table named app.orders.");
  expect(await requests(page)).toEqual([]);
  await rename(page);
  await field(page).fill("members");
  await page.keyboard.press("Enter");
  await expect.poll(() => note()).toBe(text.replace("app.users", "app.members"));
});

test("a note that changed before native answers keeps its text", async ({ page }) => {
  await open(page, shop, shop.indexOf("users (\n"), { renameDelayMs: 400 });
  const note = reader(page, shop);
  await rename(page);
  await field(page).fill("people");
  await page.keyboard.press("Enter");
  await expect(page.locator(".cm-content")).toBeFocused();
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.type("X");
  expect(await note()).toBe(shop + "X");
  // Other notes may already hold the new name, so the user is told this one does not.
  await expect(toast(page)).toHaveText("This note changed meanwhile, so it was not renamed. Run the rename again.");
  expect(await requests(page)).toHaveLength(1);
  expect(await note()).toBe(shop + "X");
});

test("the palette lists the command", async ({ page }) => {
  await open(page, shop, 0);
  await receive(page, { type: "showPalette" });
  await page.keyboard.type("rename table");
  await expect(page.getByRole("dialog", { name: "Commands" }).locator(".palette-title")).toHaveText(["Rename Table or Column…"]);
});
