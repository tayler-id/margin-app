import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M27.10: Import Schema reads a connection's tables into a proposal, and only Accept changes the note.
const note = "---\nconnection: local\n---\n\nNotes on the shop.\n";
const ddl = "CREATE TABLE notes (id INTEGER PRIMARY KEY, title TEXT);\n";

async function importInto(page: Page, text: string, schemaReply: unknown, caret: "end" | "top" = "end"): Promise<void> {
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page, { schemaReply });
  await receive(page, { type: "openDocument", id: "Shop.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  await page.keyboard.press(caret === "end" ? "Meta+ArrowDown" : "Meta+ArrowUp");
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Import Schema");
  await page.keyboard.press("Enter");
}

const proposal = (page: Page) => page.getByRole("region", { name: "Schema from local" });
const toast = (page: Page) => page.locator(".toast");
const asked = (page: Page) => page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent.filter(({ type }) => type === "importSchema"));
const flushed = (page: Page) => receive(page, { type: "flush" }) as Promise<{ text: string; authorship?: unknown[] } | null>;

test("a schema arrives as a proposal below the caret, and the note keeps its bytes until Accept", async ({ page }) => {
  await importInto(page, note, { sql: ddl, engine: "postgresql" });
  await expect(proposal(page)).toBeVisible();
  await expect(proposal(page).locator(".cm-proposal-usage")).toHaveText("From local");
  expect(await asked(page)).toEqual([{ type: "importSchema", connection: "local" }]);
  expect(await flushed(page)).toBeNull();
  await proposal(page).getByRole("button", { name: "Accept All" }).click();
  const reply = await flushed(page);
  expect(reply?.text).toBe(`---\nconnection: local\n---\n\nNotes on the shop.\n\n\`\`\`sql\n${ddl}\`\`\`\n`);
  expect(reply?.authorship).toBeUndefined();
  await expect(toast(page)).toHaveCount(0);
});

test("with the caret at the top of the note, in its front matter, the schema goes under the front matter and not into it", async ({ page }) => {
  await importInto(page, note, { sql: ddl, engine: "postgresql" }, "top");
  await expect(proposal(page)).toBeVisible();
  await proposal(page).getByRole("button", { name: "Accept All" }).click();
  expect((await flushed(page))?.text).toBe(`---\nconnection: local\n---\n\n\`\`\`sql\n${ddl}\`\`\`\n\nNotes on the shop.\n`);
});

test("while native reads, the proposal says Reading and the note is untouched", async ({ page }) => {
  await importInto(page, note, "hold");
  await expect(proposal(page).locator(".cm-proposal-kicker")).toHaveText("Reading");
  expect(await flushed(page)).toBeNull();
});

test("a database that refuses says why and changes nothing", async ({ page }) => {
  await importInto(page, note, { failure: 'password authentication failed for user "margin"' });
  await expect(proposal(page).locator(".cm-proposal-message")).toHaveText('password authentication failed for user "margin"');
  expect(await flushed(page)).toBeNull();
});

test("an empty database says so", async ({ page }) => {
  await importInto(page, note, { sql: "", engine: "sqlite" });
  await expect(proposal(page).locator(".cm-proposal-message")).toHaveText("This database has no tables.");
});

test("a note with no connection asks for one and asks native nothing", async ({ page }) => {
  await importInto(page, "Notes on the shop.\n", { sql: ddl, engine: "sqlite" });
  await expect(toast(page)).toHaveText("Name a connection with connection: in this note's front matter.");
  expect(await asked(page)).toEqual([]);
});

test("a SQLite schema in a note checked as PostgreSQL says how to check it as SQLite", async ({ page }) => {
  await importInto(page, note, { sql: ddl, engine: "sqlite" });
  await expect(proposal(page)).toBeVisible();
  await expect(toast(page)).toHaveText("Add sql: sqlite to the front matter, so the check reads SQLite's types.");
});

test("a SQLite schema in a note already checked as SQLite needs no advice", async ({ page }) => {
  await importInto(page, "---\nconnection: local\nsql: sqlite\n---\n\nNotes.\n", { sql: ddl, engine: "sqlite" });
  await expect(proposal(page)).toBeVisible();
  await expect(toast(page)).toHaveCount(0);
});

// M51.2: a MySQL schema lands as MySQL wrote it, and a note not checked as MySQL is told how to be.
test("a MySQL schema arrives as written, and a note not checked as MySQL is told to add sql: mysql", async ({ page }) => {
  const mysql = "CREATE TABLE `notes` (\n  `id` int NOT NULL\n) ENGINE=InnoDB;\n";
  await importInto(page, note, { sql: mysql, engine: "mysql" });
  await expect(proposal(page)).toContainText("ENGINE=InnoDB;");
  await expect(toast(page)).toHaveText("Add sql: mysql to the front matter, so the check reads MySQL's types.");
});

test("a MySQL schema in a note already checked as MySQL needs no advice", async ({ page }) => {
  const mysql = "CREATE TABLE `notes` (\n  `id` int NOT NULL\n) ENGINE=InnoDB;\n";
  await importInto(page, "---\nconnection: local\nsql: mysql\n---\n\nNotes.\n", { sql: mysql, engine: "mysql" });
  await expect(proposal(page)).toBeVisible();
  await expect(toast(page)).toHaveCount(0);
});
