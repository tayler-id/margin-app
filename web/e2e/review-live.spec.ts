import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M23.8: what a note's connection adds to Review. Read Table Sizes asks the database for the rows
// of the note's tables, and Run Plan asks it for one statement's plan. Each starts from a command
// the user runs, and nothing reaches the connection before that.

type Sent = { type: string; [key: string]: unknown };
type Reply = { columns: string[]; rows: (string | null)[][]; truncated: boolean; failure?: string };
const connections: Record<string, { name: string; engine: string; environment: string; allowWrites: boolean }> = {
  staging: { name: "staging", engine: "postgresql", environment: "development", allowWrites: false },
  dev: { name: "dev", engine: "postgresql", environment: "development", allowWrites: true },
  prod: { name: "prod", engine: "postgresql", environment: "production", allowWrites: true },
  probe: { name: "probe", engine: "sqlite", environment: "development", allowWrites: false },
  shop: { name: "shop", engine: "mysql", environment: "development", allowWrites: false },
};

const fence = (text: string): string => "```sql\n" + text + "\n```\n";
const schema = "CREATE TABLE users (\n  id bigint PRIMARY KEY\n);\nCREATE TABLE orders (\n  id bigint PRIMARY KEY,\n  user_id bigint NOT NULL REFERENCES users (id),\n  note text\n);\nCREATE TABLE logs (\n  id bigint PRIMARY KEY\n);";
const select = "SELECT id FROM orders\nWHERE note = 'late';";
const update = "UPDATE orders SET note = 'x' WHERE id = 7;";
const note = (connection: string | null, front = ""): string => (connection ? `---\nconnection: ${connection}\n${front}---\n` : "") + "# Shop\n\n" + fence(schema) + "\n" + fence(select + "\n" + update);

const sizesAsked = "SELECT t.at, c.reltuples::bigint FROM (VALUES (0, to_regclass('users')), (1, to_regclass('orders')), (2, to_regclass('logs'))) AS t (at, id) JOIN pg_class c ON c.oid = t.id WHERE c.relkind IN ('r', 'p') ORDER BY t.at";
const sizes: Reply = { columns: ["at", "reltuples"], rows: [["0", "12"], ["1", "2400000"]], truncated: false };
const seqScan = '[\n  {\n    "Plan": {\n      "Node Type": "Seq Scan",\n      "Relation Name": "orders",\n      "Plan Rows": 20,\n      "Filter": "(note = \'late\'::text)"\n    }\n  }\n]';
const plan: Reply = { columns: ["QUERY PLAN"], rows: [[seqScan]], truncated: false };
const indexScan: Reply = { columns: ["QUERY PLAN"], rows: [['[{"Plan": {"Node Type": "Index Scan", "Relation Name": "orders", "Plan Rows": 1}}]']], truncated: false };

/** Opens a note with stand-ins for native: each connection above, and for a run the reply whose key the statement starts with. `hold` keeps every reply back until release(). */
async function open(page: Page, text: string, replies: Record<string, Reply> = {}, hold = false): Promise<void> {
  await page.setViewportSize({ width: 760, height: 700 });
  await openEditorPage(page);
  await page.evaluate(
    ({ known, scripted, held }) => {
      const scope = window as unknown as { __release?: () => void; webkit: { messageHandlers: { margin: { postMessage(message: { type: string; connection?: string; sql?: string }): unknown } } } };
      const margin = scope.webkit.messageHandlers.margin;
      const original = margin.postMessage;
      const gate = new Promise<void>((release) => {
        scope.__release = release;
      });
      margin.postMessage = (message) => {
        const sent = original(message);
        if (message.type === "queryTarget" && message.connection === "broken") return Promise.resolve({ problem: "Margin cannot read connections.json, so it does not know broken. Settings, under Databases, says why." });
        if (message.type === "queryTarget") return Promise.resolve(known[message.connection ?? ""] ? { target: known[message.connection ?? ""] } : {});
        if (message.type !== "runQuery") return sent;
        const key = Object.keys(scripted).find((start) => (message.sql ?? "").startsWith(start));
        const reply = key === undefined ? { columns: [], rows: [], truncated: false, failure: "No reply was scripted for this statement." } : scripted[key];
        return held ? gate.then(() => reply) : Promise.resolve(reply);
      };
    },
    { known: connections, scripted: replies, held: hold },
  );
  await receive(page, { type: "openDocument", id: "Shop.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const command = (page: Page, name: string) => receive(page, { type: "runCommand", name });
const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: Sent[] }).__sent.filter((message) => message.type === wanted), type);
const runs = (page: Page) => sent(page, "runQuery");
const list = (page: Page) => page.getByRole("listbox", { name: "Review" });
const rows = (page: Page) => list(page).getByRole("option");
const shown = (page: Page) =>
  rows(page).evaluateAll((items) =>
    items.map((item) =>
      [...item.children]
        .filter((child) => !child.classList.contains("cm-review-below"))
        .map((child) => [...child.childNodes].map((node) => (node instanceof HTMLElement && node.classList.contains("cm-list-lead") ? `${node.textContent ?? ""}  ` : (node.textContent ?? ""))).join("")),
    ),
  );
const actions = (page: Page) => page.locator(".cm-list-actions button");
const lastLine = (page: Page) => page.locator(".cm-review .cm-outline-empty");
const toast = (page: Page) => page.locator(".toast");
const sheet = (page: Page) => page.getByRole("dialog", { name: "Run Statement" });
const caretIn = (page: Page, text: string) => page.locator(".cm-line", { hasText: text }).first().click();
const selected = (page: Page) => page.evaluate(() => window.getSelection()?.toString() ?? "");

const asWritten = [
  ["Indexes", "i Note  orders.user_id references users and has no index", "Inferred · line 12"],
  ["Queries", "i Note  orders.note is filtered on, and no index starts with it", "Inferred · line 22"],
];
const withSizes = [
  ["Indexes", "! Warning  orders.user_id references users and has no index, and staging holds about 2,400,000 rows in orders", "Inferred · line 12"],
  ["Queries", "! Warning  orders.note is filtered on, and no index starts with it, and staging holds about 2,400,000 rows in orders", "Inferred · line 22"],
];
const planRow = ["Plans", "i Note  Seq Scan on orders reads every row and keeps those where (note = 'late'::text)", "Observed on staging · line 21"];

test("opening a note and opening Review reach no connection", async ({ page }) => {
  await open(page, note("staging"), { SELECT: sizes });
  await command(page, "schema.review");
  expect(await shown(page)).toEqual(asWritten);
  await page.waitForTimeout(500);
  expect(await sent(page, "queryTarget")).toEqual([]);
  expect(await runs(page)).toEqual([]);
});

test("Read Table Sizes asks PostgreSQL once, read-only, for the note's own tables, opens Review, and each finding says where its number is from", async ({ page }) => {
  await open(page, note("staging"), { SELECT: sizes });
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Read Table Sizes");
  await page.keyboard.press("Enter");
  await expect(rows(page)).toHaveCount(2);
  expect(await shown(page)).toEqual(withSizes);
  expect(await runs(page)).toEqual([{ type: "runQuery", connection: "staging", sql: sizesAsked, confirmed: false }]);
  // logs is in the note and the database gave it no number.
  await expect(lastLine(page)).toHaveText("Table sizes are from staging. It gave none for logs.");
  await expect(page.getByRole("combobox", { name: "Filter findings" })).toBeFocused();
  // The numbers stay with the note while the list is closed and opened again, and nothing more is asked.
  await page.keyboard.press("Escape");
  await command(page, "schema.review");
  expect(await shown(page)).toEqual(withSizes);
  expect(await runs(page)).toHaveLength(1);
});

test("a finding that goes by a table's size has a Read Sizes button when the note names a connection, and no other finding has", async ({ page }) => {
  await open(page, note("staging") + "\n" + fence("SELECT * FROM users;"), { SELECT: sizes });
  await command(page, "schema.review");
  await expect(actions(page)).toHaveText(["Explain ⌥↩", "Copy Check ⇧⌘C", "Apply Fix ⌘↩", "Dismiss ⌘D", "Read Sizes ⌥⌘S"]);
  await page.keyboard.press("ArrowDown");
  await expect(actions(page)).toHaveText(["Explain ⌥↩", "Apply Fix ⌘↩", "Dismiss ⌘D", "Read Sizes ⌥⌘S"]);
  await page.keyboard.press("ArrowDown");
  await expect(rows(page).nth(2)).toContainText("SELECT * takes every column of users");
  await expect(actions(page)).toHaveText(["Explain ⌥↩", "Apply Fix ⌘↩", "Dismiss ⌘D"]);
  // Its key does nothing on a finding that has no such button.
  await page.keyboard.press("Alt+Meta+s");
  expect(await runs(page)).toEqual([]);
  // On a Mac, Option changes the letter the key types, so the key is known by its place and not by its letter.
  await page.keyboard.press("ArrowUp");
  await page.getByRole("combobox", { name: "Filter findings" }).evaluate((field) => field.dispatchEvent(new KeyboardEvent("keydown", { key: "\u00df", code: "KeyS", altKey: true, metaKey: true, bubbles: true, cancelable: true })));
  await expect(rows(page).first()).toContainText("staging holds about 2,400,000 rows in orders");
  expect(await runs(page)).toHaveLength(1);
  await expect(page.getByRole("combobox", { name: "Filter findings" })).toBeFocused();
});

test("with no connection in the note there is no Read Sizes button, and the command says what is missing", async ({ page }) => {
  await open(page, note(null));
  await command(page, "schema.review");
  await expect(actions(page)).toHaveText(["Explain ⌥↩", "Copy Check ⇧⌘C", "Apply Fix ⌘↩", "Dismiss ⌘D"]);
  await command(page, "database.readSizes");
  await expect(toast(page)).toHaveText("Name a connection with connection: in this note's front matter.");
  expect(await sent(page, "queryTarget")).toEqual([]);
});

test("SQLite is asked which tables it holds and then for their counts, and a count is said without about", async ({ page }) => {
  const held: Reply = { columns: ["name"], rows: [["users"], ["orders"]], truncated: false };
  const counts: Reply = { columns: ["at", "count(*)"], rows: [["0", "3"], ["1", "250000"]], truncated: false };
  await open(page, note("probe", "sql: sqlite\n"), { "SELECT name": held, "SELECT 0": counts });
  await command(page, "database.readSizes");
  await expect(rows(page)).toHaveCount(1);
  expect(await shown(page)).toEqual([["Queries", "! Warning  orders.note is filtered on, and no index starts with it, and probe holds 250,000 rows in orders", "Inferred · line 23"]]);
  expect((await runs(page)).map(({ sql, confirmed }) => [sql, confirmed])).toEqual([
    ["SELECT name FROM sqlite_master WHERE type = 'table'", false],
    ["SELECT 0 AS at, count(*) FROM users UNION ALL SELECT 1, count(*) FROM orders", false],
  ]);
  await expect(lastLine(page)).toHaveText("Table sizes are from probe. It gave none for logs.");
});

// M23.8's MySQL half: Read Table Sizes said MySQL was not read.
test("MySQL is asked for its estimate of each table, read-only, and Review goes by it", async ({ page }) => {
  const estimate: Reply = { columns: ["at", "TABLE_ROWS"], rows: [["1", "2400000"]], truncated: false };
  await open(page, note("shop"), { "SELECT t.at, s.TABLE_ROWS": estimate });
  await command(page, "database.readSizes");
  await expect(lastLine(page)).toHaveText("Table sizes are from shop. It gave none for users and logs.");
  expect((await runs(page)).map(({ sql, confirmed }) => [sql, confirmed])).toEqual([
    ["SELECT t.at, s.TABLE_ROWS FROM (SELECT 0 AS at, NULL AS space, 'users' AS name UNION ALL SELECT 1, NULL, 'orders' UNION ALL SELECT 2, NULL, 'logs') AS t JOIN information_schema.TABLES s ON s.TABLE_SCHEMA = COALESCE(t.space, DATABASE()) AND s.TABLE_NAME = t.name AND s.TABLE_TYPE = 'BASE TABLE' ORDER BY t.at", false],
  ]);
});

test("a connection that is not on this Mac, and one that fails, each say so and change nothing", async ({ page }) => {
  await open(page, note("nowhere"));
  await command(page, "database.readSizes");
  await expect(toast(page)).toHaveText("No connection named nowhere on this Mac.");
  await expect(list(page)).toHaveCount(0);

  await open(page, note("staging"), { SELECT: { columns: [], rows: [], truncated: false, failure: "The server closed the connection." } });
  await command(page, "schema.review");
  await command(page, "database.readSizes");
  await expect(toast(page)).toHaveText("The server closed the connection.");
  expect(await shown(page)).toEqual(asWritten);
  await expect(lastLine(page)).toBeHidden();
});

test("Run Plan sends the statement at the caret after EXPLAIN alone, read-only and with no sheet, and Review opens on the plan's finding", async ({ page }) => {
  await open(page, note("staging"), { EXPLAIN: plan });
  await caretIn(page, "WHERE note");
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Run Plan");
  await page.keyboard.press("Enter");
  await expect(rows(page)).toHaveCount(3);
  expect(await runs(page)).toEqual([{ type: "runQuery", connection: "staging", sql: "EXPLAIN (FORMAT JSON) SELECT id FROM orders\nWHERE note = 'late'", confirmed: false }]);
  await expect(sheet(page)).toHaveCount(0);
  expect(await shown(page)).toEqual([...asWritten, planRow]);
  // The finding that just came is the chosen one, and Enter goes to its statement.
  await expect(rows(page).nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(actions(page)).toHaveText(["Explain ⌥↩", "Dismiss ⌘D"]);
  await page.keyboard.press("Enter");
  await expect(list(page)).toHaveCount(0);
  expect(await selected(page)).toBe(select);
});

test("Run Plan with ANALYZE runs a SELECT as Run does, read-only and with no sheet", async ({ page }) => {
  await open(page, note("staging"), { EXPLAIN: plan });
  await caretIn(page, "WHERE note");
  await command(page, "database.runPlanAnalyze");
  await expect(rows(page)).toHaveCount(3);
  expect(await runs(page)).toEqual([{ type: "runQuery", connection: "staging", sql: "EXPLAIN (ANALYZE, FORMAT JSON) SELECT id FROM orders\nWHERE note = 'late'", confirmed: false }]);
  await expect(sheet(page)).toHaveCount(0);
});

test("ANALYZE runs the statement, so for one that writes the sheet shows first, and a read-only connection refuses it", async ({ page }) => {
  await open(page, note("dev"), { EXPLAIN: indexScan });
  await caretIn(page, "UPDATE orders");
  await command(page, "database.runPlanAnalyze");
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page)).toContainText("Run on dev");
  await expect(sheet(page)).toContainText("dev, Development");
  await expect(sheet(page).locator(".run-sheet-operations li")).toHaveText(["EXPLAIN ANALYZE UPDATE on orders"]);
  await expect(sheet(page)).toContainText("This changes rows, and Margin cannot undo it.");
  expect(await runs(page)).toEqual([]);
  await sheet(page).getByRole("button", { name: "Run" }).click();
  await expect(toast(page)).toHaveText("The plan from dev raised nothing.");
  expect(await runs(page)).toEqual([{ type: "runQuery", connection: "dev", sql: "EXPLAIN (ANALYZE, FORMAT JSON) UPDATE orders SET note = 'x' WHERE id = 7", confirmed: true }]);
  await expect(list(page)).toHaveCount(0);

  // Cancel sends nothing.
  await open(page, note("dev"), { EXPLAIN: indexScan });
  await caretIn(page, "UPDATE orders");
  await command(page, "database.runPlanAnalyze");
  await sheet(page).getByRole("button", { name: "Cancel" }).click();
  expect(await runs(page)).toEqual([]);

  // Production wants its name typed, as for any write.
  await open(page, note("prod"), { EXPLAIN: indexScan });
  await caretIn(page, "UPDATE orders");
  await command(page, "database.runPlanAnalyze");
  await expect(sheet(page).getByRole("button", { name: "Run" })).toBeDisabled();
  await sheet(page).getByRole("textbox").fill("prod");
  await expect(sheet(page).getByRole("button", { name: "Run" })).toBeEnabled();

  await open(page, note("staging"), { EXPLAIN: indexScan });
  await caretIn(page, "UPDATE orders");
  await command(page, "database.runPlanAnalyze");
  await expect(toast(page)).toHaveText("staging is read-only, so Margin did not run EXPLAIN ANALYZE UPDATE on orders.");
  await expect(sheet(page)).toHaveCount(0);
  expect(await runs(page)).toEqual([]);
  // A plain plan of the same statement runs nothing, so it goes to the read-only connection.
  await command(page, "database.runPlan");
  await expect.poll(() => runs(page)).toEqual([{ type: "runQuery", connection: "staging", sql: "EXPLAIN (FORMAT JSON) UPDATE orders SET note = 'x' WHERE id = 7", confirmed: false }]);
});

test("a plan stays with its statement through an edit elsewhere, and goes when the statement changes", async ({ page }) => {
  await open(page, note("staging"), { EXPLAIN: plan });
  await caretIn(page, "WHERE note");
  await command(page, "database.runPlan");
  await expect(rows(page)).toHaveCount(3);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.type("Notes");
  await expect.poll(() => shown(page)).toEqual([...asWritten, planRow]);
  // A line above moves the statement, and the finding moves with it.
  await caretIn(page, "Shop");
  await page.keyboard.press("End");
  await page.keyboard.type("\nA line");
  await expect.poll(async () => (await shown(page))[2]).toEqual(["Plans", planRow[1], "Observed on staging · line 22"]);
  // The statement itself changed, so the plan is of something else and goes.
  await caretIn(page, "WHERE note");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type(" AND id > 3");
  await expect(rows(page)).toHaveCount(2);
  expect(await runs(page)).toHaveLength(1);
});

test("Dismiss on a plan's finding writes its comment above the statement, and the finding goes", async ({ page }) => {
  await open(page, note("staging"), { EXPLAIN: plan });
  await caretIn(page, "WHERE note");
  await command(page, "database.runPlan");
  await expect(rows(page).nth(2)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Meta+d");
  await expect(page.getByRole("textbox", { name: "Why is this finding fine here?" })).toBeFocused();
  await page.keyboard.type("orders is small");
  await page.keyboard.press("Enter");
  await expect(rows(page)).toHaveCount(2);
  await expect(lastLine(page)).toHaveText("1 finding is dismissed by a comment in this note.");
  const flushed = (await receive(page, { type: "flush" })) as { text: string };
  expect(flushed.text).toContain("-- margin-review: ignore plan-seq-scan-filter [Seq Scan on orders reads every row and keeps those where (note = 'late'::text)] orders is small\nSELECT id FROM orders\nWHERE note = 'late';");
});

test("Run Plan says why it cannot: no statement at the caret, a connection that is not PostgreSQL, a failure, a reply with no plan, and a plan that raises nothing", async ({ page }) => {
  await open(page, note("staging"), { EXPLAIN: plan });
  await caretIn(page, "Shop");
  await command(page, "database.runPlan");
  await expect(toast(page)).toHaveText("Put the caret in a statement in a sql block.");
  expect(await sent(page, "queryTarget")).toEqual([]);

  await open(page, note("probe"), { EXPLAIN: plan });
  await caretIn(page, "WHERE note");
  await command(page, "database.runPlan");
  await expect(toast(page)).toHaveText("Run Plan reads PostgreSQL's plans, and probe is SQLite.");
  expect(await runs(page)).toEqual([]);

  await open(page, note("staging"), { EXPLAIN: { columns: [], rows: [], truncated: false, failure: 'relation "orders" does not exist' } });
  await caretIn(page, "WHERE note");
  await command(page, "database.runPlan");
  await expect(toast(page)).toHaveText('relation "orders" does not exist');
  await expect(list(page)).toHaveCount(0);

  await open(page, note("staging"), { EXPLAIN: { columns: ["QUERY PLAN"], rows: [["Seq Scan on orders"]], truncated: false } });
  await caretIn(page, "WHERE note");
  await command(page, "database.runPlan");
  await expect(toast(page)).toHaveText("staging gave no plan for this statement.");

  await open(page, note("staging"), { EXPLAIN: indexScan });
  await caretIn(page, "WHERE note");
  await command(page, "database.runPlan");
  await expect(toast(page)).toHaveText("The plan from staging raised nothing.");
  await expect(list(page)).toHaveCount(0);
});

test("a plan that comes after the note changed is of text that is gone, so it is left out and a toast says so", async ({ page }) => {
  await open(page, note("staging"), { EXPLAIN: plan }, true);
  await caretIn(page, "WHERE note");
  await command(page, "database.runPlan");
  await expect.poll(async () => (await runs(page)).length).toBe(1);
  await page.keyboard.press("Home");
  await page.keyboard.type(" ");
  await page.evaluate(() => (window as unknown as { __release(): void }).__release());
  await expect(toast(page)).toHaveText("The statement changed meanwhile, so the plan was left out. Run Plan again.");
  await expect(list(page)).toHaveCount(0);
});

test("in a panel as narrow as the real one, a title that holds a table's size wraps, so its number is not cut off", async ({ page }) => {
  await open(page, note("staging"), { SELECT: sizes });
  await page.setViewportSize({ width: 510, height: 700 });
  await command(page, "database.readSizes");
  await expect(rows(page).first()).toContainText("staging holds about 2,400,000 rows in orders");
  // The row holds its kicker, its title and its detail. The detail is one line, and the title is now more than one.
  const fits = await rows(page).first().evaluate((row) => {
    const [, title, detail] = [...row.children] as HTMLElement[];
    return { inRow: row.scrollWidth <= row.clientWidth, wraps: (title?.offsetHeight ?? 0) > (detail?.offsetHeight ?? 0) * 1.5 };
  });
  expect(fits).toEqual({ inRow: true, wraps: true });
});

test("a note with nothing to raise still says so once its sizes are read, and where they are from", async ({ page }) => {
  const quiet = "---\nconnection: staging\n---\n" + fence("CREATE TABLE users (\n  id bigint PRIMARY KEY\n);");
  await open(page, quiet, { SELECT: { columns: ["at", "reltuples"], rows: [["0", "12"]], truncated: false } });
  await command(page, "database.readSizes");
  await expect(lastLine(page)).toHaveText("Review found nothing to raise in this note. Table sizes are from staging.");
  await expect(rows(page)).toHaveCount(0);
});

test("a plan that comes while the list is open is drawn into it, and its finding is the chosen row", async ({ page }) => {
  await open(page, note("staging"), { EXPLAIN: plan });
  await command(page, "schema.review");
  await expect(rows(page).first()).toHaveAttribute("aria-selected", "true");
  await caretIn(page, "WHERE note");
  await command(page, "database.runPlan");
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(rows(page).first()).toHaveAttribute("aria-selected", "false");
});

test("two findings of one rule from one plan sit on one statement, and a model's answer about the first is not shown under the second", async ({ page }) => {
  const twoScans = '[{"Plan": {"Node Type": "Append", "Plans": [{"Node Type": "Seq Scan", "Relation Name": "orders", "Filter": "(note = \'late\'::text)"}, {"Node Type": "Seq Scan", "Relation Name": "orders_old", "Filter": "(note = \'late\'::text)"}]}}]';
  await open(page, note("staging"), { EXPLAIN: { columns: ["QUERY PLAN"], rows: [[twoScans]], truncated: false } });
  await receive(page, { type: "setAI", enabled: true });
  await caretIn(page, "WHERE note");
  await command(page, "database.runPlan");
  await expect(rows(page)).toHaveCount(4);
  expect((await shown(page)).slice(2)).toEqual([
    ["Plans", "i Note  Seq Scan on orders reads every row and keeps those where (note = 'late'::text)", "Observed on staging · line 21"],
    ["i Note  Seq Scan on orders_old reads every row and keeps those where (note = 'late'::text)", "Observed on staging · line 21"],
  ]);
  await expect(rows(page).nth(2)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Alt+Enter");
  await expect.poll(async () => (await sent(page, "aiRun")).length).toBe(1);
  await receive(page, { type: "aiText", run: 1, text: "The scan reads all of orders." });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
  await expect(page.locator(".cm-review-ai p")).toHaveText("The scan reads all of orders.");
  await page.keyboard.press("ArrowDown");
  await expect(rows(page).nth(3)).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".cm-review-explain")).toHaveCount(1);
  await expect(page.locator(".cm-review-ai")).toHaveCount(0);
});

// M23-P3.7: a plan was left out for an edit anywhere in the note, where the list keeps one through an edit elsewhere.
test("a plan that comes after an edit elsewhere in the note is kept, and Review opens on its finding", async ({ page }) => {
  await open(page, note("staging"), { EXPLAIN: plan }, true);
  await caretIn(page, "WHERE note");
  await command(page, "database.runPlan");
  await expect.poll(async () => (await runs(page)).length).toBe(1);
  await expect(toast(page)).toHaveText("Asking staging for the plan. Esc stops it.");
  await page.locator(".cm-line", { hasText: "# Shop" }).click();
  await page.keyboard.press("End");
  await page.keyboard.type("s");
  await page.evaluate(() => (window as unknown as { __release(): void }).__release());
  await expect(list(page)).toBeVisible();
  await expect(list(page).locator('[aria-selected="true"]')).toContainText("staging");
});

// M23-P3.7: sizes from staging still said so after the note named another connection.
test("table sizes from one connection go when the note names another", async ({ page }) => {
  await open(page, note("staging"), { [sizesAsked]: sizes });
  await command(page, "database.readSizes");
  await expect(lastLine(page)).toContainText("Table sizes are from staging.");
  // What the read said while it waited goes when its answer comes.
  await expect(toast(page)).toHaveCount(0);
  await receive(page, { type: "applyExternalText", id: "Shop.md", text: note("dev") });
  if ((await list(page).count()) === 0) await command(page, "schema.review");
  await expect(list(page)).toBeVisible();
  await expect(lastLine(page)).not.toContainText("staging");
});

// M23.8: a run for sizes showed nothing while it waited and had no Stop of its own.
test("Read Table Sizes says what it is asking and of which connection, and Esc stops it", async ({ page }) => {
  await open(page, note("staging"), { [sizesAsked]: sizes }, true);
  await command(page, "database.readSizes");
  await expect(toast(page)).toHaveText("Reading table sizes from staging. Esc stops it.");
  await page.keyboard.press("Escape");
  await expect.poll(() => sent(page, "cancelQuery")).toEqual([{ type: "cancelQuery", connection: "staging" }]);
  await expect(toast(page)).toHaveText("Stopped.");
  await page.evaluate(() => (window as unknown as { __release(): void }).__release());
  await page.waitForTimeout(300);
  await expect(list(page)).toHaveCount(0);
});

// M23.8: Esc in the open list closed it and left the read going, which then opened it again.
test("Esc in the open list stops a read the list is waiting on, and SQLite is sent no second statement", async ({ page }) => {
  const held: Reply = { columns: ["name"], rows: [["users"], ["orders"]], truncated: false };
  await open(page, note("probe", "sql: sqlite\n"), { "SELECT name": held }, true);
  await command(page, "schema.review");
  await expect(list(page)).toBeVisible();
  await command(page, "database.readSizes");
  await expect(toast(page)).toHaveText("Reading table sizes from probe. Esc stops it.");
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  await expect.poll(() => sent(page, "cancelQuery")).toEqual([{ type: "cancelQuery", connection: "probe" }]);
  await expect(toast(page)).toHaveText("Stopped.");
  await page.evaluate(() => (window as unknown as { __release(): void }).__release());
  await page.waitForTimeout(300);
  expect((await runs(page)).map(({ sql }) => sql)).toEqual(["SELECT name FROM sqlite_master WHERE type = 'table'"]);
  await expect(list(page)).toHaveCount(0);
});

// M23-P3.7: with the doc check gone, a plan could land in another note that holds the same statement.
test("a plan that comes after the user opened another note goes nowhere", async ({ page }) => {
  await open(page, note("staging"), { EXPLAIN: plan }, true);
  await caretIn(page, "WHERE note");
  await command(page, "database.runPlan");
  await expect.poll(async () => (await runs(page)).length).toBe(1);
  await receive(page, { type: "openDocument", id: "Other.md", epoch: 2, text: note("staging"), profile: "all" });
  await page.evaluate(() => (window as unknown as { __release(): void }).__release());
  await page.waitForTimeout(300);
  await expect(list(page)).toHaveCount(0);
  await command(page, "schema.review");
  await expect(list(page)).toBeVisible();
  expect((await shown(page)).some((row) => row.join(" ").includes("staging"))).toBe(false);
});

// M23-P3.7: sizes from staging that came after the note named dev were kept as dev's.
test("sizes that come after the note named another connection are left out, and a toast says so", async ({ page }) => {
  await open(page, note("staging"), { [sizesAsked]: sizes }, true);
  await command(page, "database.readSizes");
  await expect.poll(async () => (await runs(page)).length).toBe(1);
  await receive(page, { type: "applyExternalText", id: "Shop.md", text: note("dev") });
  await page.evaluate(() => (window as unknown as { __release(): void }).__release());
  await expect(toast(page)).toHaveText("The note's connection changed meanwhile, so what staging gave was left out.");
  await command(page, "schema.review");
  await expect(list(page)).toBeVisible();
  await expect(lastLine(page)).not.toContainText("staging");
});

// M27-P3-5: a damaged connections.json read as "No connection named broken on this Mac."
test("Read Table Sizes says why native cannot look the connection up", async ({ page }) => {
  await open(page, note("broken"), { [sizesAsked]: sizes });
  await command(page, "database.readSizes");
  await expect(toast(page)).toHaveText("Margin cannot read connections.json, so it does not know broken. Settings, under Databases, says why.");
  expect(await runs(page)).toEqual([]);
});
