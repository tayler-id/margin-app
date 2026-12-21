import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M27.11: Compare with Database lists what differs between the note's schema and its server's.
const note = "---\nconnection: local\n---\n\n```sql\nCREATE TABLE books (id serial, title text);\nCREATE TABLE orders (id int);\n```\n";
const held = "CREATE TABLE books (\n  id serial,\n  title character varying(200)\n);\nCREATE TABLE audit (at timestamp with time zone);\n";

async function compare(page: Page, text: string, schemaReply: unknown): Promise<void> {
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page, { schemaReply });
  await receive(page, { type: "openDocument", id: "Shop.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Compare with Database");
  await page.keyboard.press("Enter");
}

const list = (page: Page) => page.getByRole("listbox", { name: "Compared with local" });
const toast = (page: Page) => page.locator(".toast");
const asked = (page: Page) => page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent.filter(({ type }) => type === "importSchema"));

test("differences open in a list, and choosing one selects it in the note", async ({ page }) => {
  await compare(page, note, { sql: held, engine: "postgresql" });
  const rows = list(page).getByRole("option");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("books.title is text here and character varying(200) on local");
  await expect(rows.nth(1)).toContainText("local has no table orders");
  await expect(rows.nth(2)).toContainText("audit is only on local");
  await expect(list(page).locator(".cm-list-kicker")).toHaveText(["Type", "Missing", "Only on the server"]);
  expect(await asked(page)).toEqual([{ type: "importSchema", connection: "local" }]);
  await rows.nth(1).click();
  await expect(list(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.getSelection()?.toString())).toBe("orders");
  expect(await receive(page, { type: "flush" })).toBeNull();
});

test("a row keeps its place when the note changes above it", async ({ page }) => {
  await compare(page, note, { sql: held, engine: "postgresql" });
  await expect(list(page).getByRole("option")).toHaveCount(3);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.type("\nAfter.\n");
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.type("Before.\n");
  const typed = (await receive(page, { type: "flush" })) as { text: string } | null;
  expect(typed?.text.slice(0, 12)).toBe("Before.\n---\n");
  await list(page).getByRole("option").nth(1).click();
  expect(await page.evaluate(() => document.getSelection()?.toString())).toBe("orders");
});

test("a note that matches its server says so", async ({ page }) => {
  await compare(page, note, { sql: "CREATE TABLE books (id serial, title text);\nCREATE TABLE orders (id integer);\n", engine: "postgresql" });
  await expect(list(page).getByRole("option")).toHaveCount(0);
  await expect(page.locator(".cm-outline-empty")).toHaveText("No differences from local");
});

test("a server that refuses says why", async ({ page }) => {
  await compare(page, note, { failure: 'password authentication failed for user "margin"' });
  await expect(toast(page)).toHaveText('password authentication failed for user "margin"');
  await expect(list(page)).toHaveCount(0);
});

test("a note with no sql block says so and asks native nothing", async ({ page }) => {
  await compare(page, "---\nconnection: local\n---\n\nNo schema here.\n", { sql: held, engine: "postgresql" });
  await expect(toast(page)).toHaveText("This note has no sql block to compare.");
  expect(await asked(page)).toEqual([]);
});

test("a note with no connection asks for one", async ({ page }) => {
  await compare(page, "```sql\nCREATE TABLE t (a int);\n```\n", { sql: held, engine: "postgresql" });
  await expect(toast(page)).toHaveText("Name a connection with connection: in this note's front matter.");
  expect(await asked(page)).toEqual([]);
});

test("a SQLite server's types are read as SQLite's own", async ({ page }) => {
  await compare(page, "---\nconnection: local\n---\n\n```sql\nCREATE TABLE notes (id integer, body text);\n```\n", { sql: "CREATE TABLE notes (id INTEGER PRIMARY KEY, body BLOB);\n", engine: "sqlite" });
  await expect(list(page).getByRole("option")).toHaveCount(1);
  await expect(list(page).getByRole("option")).toContainText("notes.body is text here and BLOB on local");
});

// M51.2: the schema check reads MySQL, so a MySQL server is compared as MySQL, its KEY lines as its indexes.
const mysqlNote = "---\nconnection: local\nsql: mysql\n---\n\n```sql\nCREATE TABLE `books` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `title` varchar(200) NOT NULL,\n  `isbn` varchar(13) DEFAULT NULL,\n  PRIMARY KEY (`id`),\n  KEY `books_title` (`title`)\n) ENGINE=InnoDB;\n```\n";
const mysqlServer = "CREATE TABLE `authors` (\n  `id` int NOT NULL,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB;\nCREATE TABLE `books` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  `title` varchar(100) NOT NULL,\n  PRIMARY KEY (`id`),\n  KEY `books_id` (`id`)\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;\n";

test("a MySQL server is compared as MySQL: a missing column, a changed type, a missing key and a table only there", async ({ page }) => {
  await compare(page, mysqlNote, { sql: mysqlServer, engine: "mysql" });
  const rows = list(page).getByRole("option");
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText("books.title is varchar(200) here and varchar(100) on local");
  await expect(rows.nth(1)).toContainText("local has no column books.isbn");
  await expect(rows.nth(2)).toContainText("local has no index books_title");
  await expect(rows.nth(3)).toContainText("authors is only on local");
  await expect(toast(page)).toHaveCount(0);
});

test("a MySQL server compared with a note not checked as MySQL is still read as MySQL, and the note is told to add sql: mysql", async ({ page }) => {
  // The note's index is a CREATE INDEX any dialect reads. It matches the server's KEY line only when the server is read as MySQL.
  const plain = "---\nconnection: local\n---\n\n```sql\nCREATE TABLE books (id int NOT NULL, title varchar(200) NOT NULL);\nCREATE INDEX books_title ON books (title);\n```\n";
  const server = "CREATE TABLE `authors` (\n  `id` int NOT NULL\n) ENGINE=InnoDB;\nCREATE TABLE `books` (\n  `id` int NOT NULL,\n  `title` varchar(200) NOT NULL,\n  KEY `books_title` (`title`)\n) ENGINE=InnoDB;\n";
  await compare(page, plain, { sql: server, engine: "mysql" });
  await expect(toast(page)).toHaveText("Add sql: mysql to the front matter, so the check reads MySQL's types.");
  const rows = list(page).getByRole("option");
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0)).toContainText("authors is only on local");
});
