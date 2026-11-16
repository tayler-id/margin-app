import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "Databases": a statement runs only when the user presses ⌘⇧↩ or Run, and a write asks first.
type Sent = { type: string; [key: string]: unknown };
const connections: Record<string, { name: string; engine: string; environment: string; allowWrites: boolean }> = {
  dev: { name: "dev", engine: "sqlite", environment: "development", allowWrites: true },
  test: { name: "test", engine: "sqlite", environment: "test", allowWrites: true },
  prod: { name: "prod", engine: "sqlite", environment: "production", allowWrites: true },
  locked: { name: "locked", engine: "sqlite", environment: "development", allowWrites: false },
};

const note = (connection: string | null, sql: string): string => `${connection ? `---\nconnection: ${connection}\n---\n` : ""}Before\n\n\`\`\`sql\n${sql}\n\`\`\`\n\nAfter\n`;

async function open(page: Page, text: string): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await page.evaluate((known) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; connection?: string }): unknown } } } }).webkit.messageHandlers.margin;
    const original = margin.postMessage;
    margin.postMessage = (message) => {
      const sent = original(message);
      if (message.type === "queryTarget" && message.connection === "broken") return Promise.resolve({ problem: "Margin cannot read connections.json, so it does not know broken. Settings, under Databases, says why." });
      if (message.type === "queryTarget") return Promise.resolve(known[message.connection ?? ""] ? { target: known[message.connection ?? ""] } : {});
      if (message.type === "runQuery") return Promise.resolve({ columns: ["n"], rows: [["1"]], truncated: false });
      return sent;
    };
  }, connections);
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
}

const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: Sent[] }).__sent.filter((message) => message.type === wanted), type);
const runs = (page: Page) => sent(page, "runQuery");
const sheet = (page: Page) => page.getByRole("dialog", { name: "Run Statement" });
const toast = (page: Page) => page.locator(".toast");

async function caretIn(page: Page, text: string): Promise<void> {
  await page.locator(".cm-line", { hasText: text }).first().click();
}

const press = (page: Page): Promise<void> => page.keyboard.press("Meta+Shift+Enter");

test("nothing runs on open", async ({ page }) => {
  await open(page, note("dev", "DELETE FROM notes;"));
  await page.waitForTimeout(800);
  expect(await runs(page)).toEqual([]);
  expect(await sent(page, "queryTarget")).toEqual([]);
});

test("nothing runs from the preview, which has no Run", async ({ page }) => {
  await open(page, note("dev", "SELECT 1;"));
  await receive(page, { type: "setMode", mode: "preview" });
  const preview = page.locator("article.preview");
  await expect(preview.locator("pre").first()).toBeVisible();
  await expect(preview.getByRole("button", { name: "Run" })).toHaveCount(0);
  await preview.locator("pre").first().click();
  await page.waitForTimeout(300);
  expect(await runs(page)).toEqual([]);
});

test("⌘⇧↩ in a block runs the block", async ({ page }) => {
  await open(page, note("dev", "SELECT 1;\nSELECT 2;"));
  await caretIn(page, "SELECT 2");
  await press(page);
  await expect.poll(() => runs(page)).toHaveLength(1);
  expect(await runs(page)).toEqual([{ type: "runQuery", connection: "dev", sql: "SELECT 1;\nSELECT 2;\n", confirmed: false }]);
});

test("⌘⇧↩ outside a block runs nothing", async ({ page }) => {
  await open(page, note("dev", "SELECT 1;"));
  await caretIn(page, "Before");
  await press(page);
  await page.waitForTimeout(300);
  expect(await runs(page)).toEqual([]);
  expect(await sent(page, "queryTarget")).toEqual([]);
  await expect(sheet(page)).toHaveCount(0);
});

test("a selection runs only what it holds", async ({ page }) => {
  await open(page, note("dev", "SELECT 1;\nSELECT 2;"));
  await caretIn(page, "SELECT 2");
  await page.keyboard.press("Home");
  await page.keyboard.press("Shift+End");
  await press(page);
  await expect.poll(() => runs(page)).toHaveLength(1);
  expect((await runs(page))[0]?.sql).toBe("SELECT 2;");
});

test("⌘↩ alone runs nothing, since it belongs to Create Note from Search and to accepting a proposal", async ({ page }) => {
  await open(page, note("dev", "SELECT 1;"));
  await caretIn(page, "SELECT 1");
  await page.keyboard.press("Meta+Enter");
  await page.waitForTimeout(300);
  expect(await sent(page, "queryTarget")).toEqual([]);
  expect(await runs(page)).toEqual([]);
});

test("a note with no connection says how to name one", async ({ page }) => {
  await open(page, note(null, "SELECT 1;"));
  await caretIn(page, "SELECT 1");
  await press(page);
  await expect(toast(page)).toHaveText("Name a connection with connection: in this note's front matter.");
  expect(await runs(page)).toEqual([]);
});

test("a name this Mac does not have says so", async ({ page }) => {
  await open(page, note("elsewhere", "SELECT 1;"));
  await caretIn(page, "SELECT 1");
  await press(page);
  await expect(toast(page)).toHaveText("No connection named elsewhere on this Mac.");
  expect(await runs(page)).toEqual([]);
});

test("a write on a read-only connection stops with the reason", async ({ page }) => {
  await open(page, note("locked", "DELETE FROM notes;"));
  await caretIn(page, "DELETE");
  await press(page);
  await expect(toast(page)).toHaveText("locked is read-only, so Margin did not run DELETE on notes.");
  await expect(sheet(page)).toHaveCount(0);
  expect(await runs(page)).toEqual([]);
});

for (const [connection, word] of [["dev", "Development"], ["test", "Test"]] as const) {
  test(`${word} shows a sheet naming the target, operation and effects`, async ({ page }) => {
    await open(page, note(connection, "DELETE FROM notes;"));
    await caretIn(page, "DELETE");
    await press(page);
    await expect(sheet(page)).toContainText(`${connection}, ${word}`);
    await expect(sheet(page)).toContainText("DELETE on notes");
    await expect(sheet(page)).toContainText("This changes rows, and Margin cannot undo it.");
    expect(await runs(page)).toEqual([]);
    await sheet(page).getByRole("button", { name: "Run" }).click();
    await expect.poll(() => runs(page)).toHaveLength(1);
    expect((await runs(page))[0]?.confirmed).toBe(true);
    await expect(sheet(page)).toHaveCount(0);
  });
}

test("Cancel runs nothing", async ({ page }) => {
  await open(page, note("dev", "DELETE FROM notes;"));
  await caretIn(page, "DELETE");
  await press(page);
  await sheet(page).getByRole("button", { name: "Cancel" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await page.waitForTimeout(200);
  expect(await runs(page)).toEqual([]);
});

test("Esc runs nothing", async ({ page }) => {
  await open(page, note("dev", "DELETE FROM notes;"));
  await caretIn(page, "DELETE");
  await press(page);
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  expect(await runs(page)).toEqual([]);
});

test("Return on the open sheet does not run, since Cancel holds the focus", async ({ page }) => {
  await open(page, note("dev", "DELETE FROM notes;"));
  await caretIn(page, "DELETE");
  await press(page);
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  expect(await runs(page)).toEqual([]);
});

test("Production refuses a wrong name, and takes the right one", async ({ page }) => {
  await open(page, note("prod", "DROP TABLE notes;"));
  await caretIn(page, "DROP");
  await press(page);
  await expect(sheet(page)).toContainText("prod, Production");
  await expect(sheet(page)).toContainText("DROP TABLE on notes");
  const run = sheet(page).getByRole("button", { name: "Run" });
  const field = sheet(page).getByRole("textbox", { name: "Type prod to run this" });
  await expect(run).toBeDisabled();
  await field.fill("Prod");
  await expect(run).toBeDisabled();
  await field.fill("pro");
  await expect(run).toBeDisabled();
  await field.press("Enter");
  expect(await runs(page)).toEqual([]);
  await field.fill("prod");
  await expect(run).toBeEnabled();
  await run.click();
  await expect.poll(() => runs(page)).toHaveLength(1);
  expect((await runs(page))[0]?.confirmed).toBe(true);
});

test("the Run button shows on a block in a note with a connection, and runs it", async ({ page }) => {
  await open(page, note("dev", "SELECT 1;"));
  const button = page.getByRole("button", { name: "Run" });
  await expect(button).toHaveCount(1);
  await button.click();
  await expect.poll(() => runs(page)).toHaveLength(1);
  expect((await runs(page))[0]?.sql).toBe("SELECT 1;\n");
});

test("a note with no connection shows no Run button", async ({ page }) => {
  await open(page, note(null, "SELECT 1;"));
  await page.waitForTimeout(800);
  await expect(page.getByRole("button", { name: "Run" })).toHaveCount(0);
});

test("each block has its own Run button", async ({ page }) => {
  await open(page, `---\nconnection: dev\n---\n\`\`\`sql\nSELECT 1;\n\`\`\`\n\n\`\`\`sql\nSELECT 2;\n\`\`\`\n`);
  await expect(page.getByRole("button", { name: "Run" })).toHaveCount(2);
  await page.getByRole("button", { name: "Run" }).nth(1).click();
  await expect.poll(() => runs(page)).toHaveLength(1);
  expect((await runs(page))[0]?.sql).toBe("SELECT 2;\n");
});

test("native can run the block that holds some text, as the memory probe does", async ({ page }) => {
  await open(page, note("locked", "SELECT count(*) FROM notes;"));
  await receive(page, { type: "runCommand", name: "runQuery", text: "count(*)" });
  await expect.poll(() => runs(page)).toEqual([{ type: "runQuery", connection: "locked", sql: "SELECT count(*) FROM notes;\n", confirmed: false }]);
});

test("a run command with no text runs the block at the caret, and with none there runs nothing", async ({ page }) => {
  await open(page, note("locked", "SELECT 1;"));
  await caretIn(page, "Before");
  await receive(page, { type: "runCommand", name: "runQuery" });
  await page.waitForTimeout(300);
  expect(await runs(page)).toEqual([]);
  await caretIn(page, "SELECT 1;");
  await receive(page, { type: "runCommand", name: "runQuery" });
  await expect.poll(() => runs(page)).toEqual([{ type: "runQuery", connection: "locked", sql: "SELECT 1;\n", confirmed: false }]);
});

/** M27.R P2.3: makes native's answer to one message type fail, as a dropped bridge or a bad reply does. */
async function failing(page: Page, type: string): Promise<void> {
  await page.evaluate((broken) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => (message.type === broken ? Promise.reject(new Error("the bridge dropped")) : previous(message));
  }, type);
}

test("a run whose reply fails says so, instead of staying on Running", async ({ page }) => {
  await open(page, note("locked", "SELECT 1;"));
  await failing(page, "runQuery");
  await caretIn(page, "SELECT 1;");
  await press(page);
  await expect(page.getByRole("region", { name: "Query result" })).toContainText("Margin could not run this.");
  await expect(page.getByRole("region", { name: "Query result" })).not.toContainText("Running");
});

test("a connection lookup that fails says so", async ({ page }) => {
  await open(page, note("locked", "SELECT 1;"));
  await failing(page, "queryTarget");
  await caretIn(page, "SELECT 1;");
  await press(page);
  await expect(toast(page)).toHaveText("Margin could not run this.");
  expect(await runs(page)).toEqual([]);
});

// M27-P3-5: a damaged connections.json read as "No connection named broken on this Mac."
test("a connection native cannot look up says why in native's words", async ({ page }) => {
  await open(page, note("broken", "SELECT 1;"));
  await caretIn(page, "SELECT 1;");
  await press(page);
  await expect(toast(page)).toHaveText("Margin cannot read connections.json, so it does not know broken. Settings, under Databases, says why.");
  expect(await runs(page)).toEqual([]);
});
