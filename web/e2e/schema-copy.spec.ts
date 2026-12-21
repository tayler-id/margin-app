import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M22.3: Copy as SQLite and Copy as MySQL write the note's PostgreSQL schema for the other
// database, put it on the clipboard with what was lost listed at its top, and say how much that was.
// The note's table starts on its fourth line, so its first column is on line 5.

const fence = (sql: string): string => "```sql\n" + sql + "\n```\n";
const shop = "# Shop\n\n" + fence("CREATE TABLE users (\n  id uuid PRIMARY KEY,\n  email text NOT NULL UNIQUE\n);");

async function open(page: Page, text: string): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 1, text, profile: "all" });
}

/** Every text the page asked native to put on the clipboard. */
const copied = async (page: Page): Promise<string[]> => ((await sent(page)) as { type: string; text?: string }[]).filter(({ type }) => type === "copyText").map(({ text }) => text ?? "");
const toast = (page: Page) => page.locator(".toast");

test("Copy as SQLite puts the schema on the clipboard for SQLite, with what changed at its top, and says how much", async ({ page }) => {
  await open(page, shop);
  await receive(page, { type: "runCommand", name: "schema.copyAsSQLite" });
  expect(await copied(page)).toEqual([
    [
      "-- From PostgreSQL, for SQLite. 1 thing changed or left out:",
      "--   uuid becomes TEXT (line 5).",
      "",
      'CREATE TABLE "users" (',
      '  "id" TEXT NOT NULL,',
      '  "email" TEXT NOT NULL,',
      '  PRIMARY KEY ("id"),',
      '  UNIQUE ("email")',
      ");",
      "",
    ].join("\n"),
  ]);
  await expect(toast(page)).toHaveText("Copied for SQLite. 1 thing changed or was left out, and the copy lists it at its top.");
});

test("Copy as MySQL writes MySQL's own types and quotes, and counts more than one change", async ({ page }) => {
  await open(page, shop);
  await receive(page, { type: "runCommand", name: "schema.copyAsMySQL" });
  expect(await copied(page)).toEqual([
    [
      "-- From PostgreSQL, for MySQL. 2 things changed or left out:",
      "--   uuid becomes CHAR(36) (line 5).",
      "--   text in a key becomes VARCHAR(255), since MySQL needs a length there (line 6).",
      "",
      "CREATE TABLE `users` (",
      "  `id` CHAR(36) NOT NULL,",
      "  `email` VARCHAR(255) NOT NULL,",
      "  PRIMARY KEY (`id`),",
      "  UNIQUE (`email`)",
      ");",
      "",
    ].join("\n"),
  ]);
  await expect(toast(page)).toHaveText("Copied for MySQL. 2 things changed or were left out, and the copy lists them at its top.");
});

test("a schema that loses nothing says so, and a note with no table copies nothing", async ({ page }) => {
  await open(page, fence("CREATE TABLE t (a integer, b text);"));
  await receive(page, { type: "runCommand", name: "schema.copyAsSQLite" });
  await expect(toast(page)).toHaveText("Copied for SQLite. Nothing was lost.");
  expect((await copied(page))[0]?.split("\n")[0]).toBe("-- From PostgreSQL, for SQLite. Nothing was lost.");
  await open(page, "Just words.\n\n" + fence("SELECT 1;"));
  await receive(page, { type: "runCommand", name: "schema.copyAsMySQL" });
  await expect(toast(page)).toHaveText("This note has no table to copy.");
  expect(await copied(page)).toEqual([]);
});

test("a note whose SQL is not PostgreSQL is not converted", async ({ page }) => {
  await open(page, "---\nsql: sqlite\n---\n\n" + fence("CREATE TABLE t (a integer);"));
  await receive(page, { type: "runCommand", name: "schema.copyAsMySQL" });
  await expect(toast(page)).toHaveText("Margin copies from PostgreSQL, and this note's SQL is SQLite.");
  expect(await copied(page)).toEqual([]);
});

test("the palette lists both commands", async ({ page }) => {
  await open(page, shop);
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("copy as sqlite");
  await expect(page.getByRole("dialog", { name: "Commands" }).locator(".palette-title")).toHaveText(["Copy as SQLite"]);
  await page.getByRole("combobox", { name: "Command" }).fill("copy as mysql");
  await expect(page.getByRole("dialog", { name: "Commands" }).locator(".palette-title")).toHaveText(["Copy as MySQL"]);
});

// M22.4: Copy as DBML and Copy as Data Dictionary write the same schema for a diagram tool and for people.

const described = "# Shop\n\n" + fence("CREATE TABLE users (\n  id uuid PRIMARY KEY,\n  email text NOT NULL UNIQUE\n);\nCOMMENT ON COLUMN users.email IS 'Login name';\nCREATE INDEX idx_users_email ON users (email) WHERE email <> '';");

test("Copy as DBML puts the schema on the clipboard as DBML, with what was left out in its comments", async ({ page }) => {
  await open(page, described);
  await receive(page, { type: "runCommand", name: "schema.copyAsDBML" });
  expect(await copied(page)).toEqual([
    ["// From the note's SQL, as DBML. 1 thing changed or left out:", "//   An index with a WHERE is left out (line 9).", "", "Table users {", "  id uuid [pk]", "  email text [not null, unique, note: 'Login name']", "}", ""].join("\n"),
  ]);
  await expect(toast(page)).toHaveText("Copied as DBML. 1 thing changed or was left out, and the copy lists it at its top.");
});

test("Copy as Data Dictionary puts a Markdown table for each table on the clipboard", async ({ page }) => {
  await open(page, described);
  await receive(page, { type: "runCommand", name: "schema.copyAsDictionary" });
  expect(await copied(page)).toEqual([
    [
      "<!-- From the note's SQL. 1 thing left out:",
      "  An index is left out (line 9).",
      "-->",
      "",
      "## users",
      "",
      "| Column | Type | Null | Default | Keys | Comment |",
      "| --- | --- | --- | --- | --- | --- |",
      "| id | uuid | no |  | PK |  |",
      "| email | text | no |  | UK | Login name |",
      "",
    ].join("\n"),
  ]);
  await expect(toast(page)).toHaveText("Copied as a data dictionary. 1 thing was left out, and the copy lists it at its top.");
});

test("both say when nothing was left out, read a note of any dialect, and copy nothing from a note with no table", async ({ page }) => {
  await open(page, "---\nsql: sqlite\n---\n\n" + fence("CREATE TABLE t (a integer);"));
  await receive(page, { type: "runCommand", name: "schema.copyAsDBML" });
  await expect(toast(page)).toHaveText("Copied as DBML. Nothing was left out.");
  await receive(page, { type: "runCommand", name: "schema.copyAsDictionary" });
  await expect(toast(page)).toHaveText("Copied as a data dictionary. Nothing was left out.");
  expect(await copied(page)).toEqual(["// From the note's SQL, as DBML. Nothing was left out.\n\nTable t {\n  a integer\n}\n", "## t\n\n| Column | Type | Null | Default | Keys | Comment |\n| --- | --- | --- | --- | --- | --- |\n| a | integer | yes |  |  |  |\n"]);
  await open(page, "Just words.\n");
  await receive(page, { type: "runCommand", name: "schema.copyAsDBML" });
  await expect(toast(page)).toHaveText("This note has no table to copy.");
  await receive(page, { type: "runCommand", name: "schema.copyAsDictionary" });
  expect(await copied(page)).toEqual([]);
});

test("the palette lists Copy as DBML and Copy as Data Dictionary", async ({ page }) => {
  await open(page, shop);
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("copy as dbml");
  await expect(page.getByRole("dialog", { name: "Commands" }).locator(".palette-title")).toHaveText(["Copy as DBML"]);
  // "data dictionary" alone also finds the template, New Data dictionary.
  await page.getByRole("combobox", { name: "Command" }).fill("copy as data");
  await expect(page.getByRole("dialog", { name: "Commands" }).locator(".palette-title")).toHaveText(["Copy as Data Dictionary"]);
});
