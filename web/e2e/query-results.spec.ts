import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "Databases": results draw under the block and never enter the file until Insert.
type Sent = { type: string; [key: string]: unknown };
type Reply = { columns: string[]; rows: (string | null)[][]; truncated: boolean; affected?: number; failure?: string };

const three: Reply = { columns: ["id", "title"], rows: [["1", "First"], ["2", null], ["3", "a|b"]], truncated: false };
const text = "---\nconnection: dev\n---\nBefore\n\n```sql\nSELECT * FROM notes;\n```\n\nAfter\n";

async function open(page: Page, note = text, reply: Reply = three, hold = false): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await page.evaluate(
    ({ held, answer }) => {
      const scope = window as unknown as { __release?: (value: unknown) => void; webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } };
      const margin = scope.webkit.messageHandlers.margin;
      const original = margin.postMessage;
      margin.postMessage = (message) => {
        const sent = original(message);
        if (message.type === "queryTarget") return Promise.resolve({ target: { name: "dev", engine: "sqlite", environment: "development", allowWrites: true } });
        if (message.type === "runQuery") return held ? new Promise((resolve) => (scope.__release = resolve)) : Promise.resolve(answer);
        return sent;
      };
    },
    { held: hold, answer: reply },
  );
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text: note, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
}

const result = (page: Page) => page.getByRole("region", { name: "Query result" });
const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: Sent[] }).__sent.filter((message) => message.type === wanted), type);
const lines = (page: Page) => page.locator(".cm-content .cm-line").allTextContents();

async function run(page: Page, line = "SELECT"): Promise<void> {
  await page.locator(".cm-line", { hasText: line }).first().click();
  await page.keyboard.press("Meta+Shift+Enter");
}

async function saved(page: Page): Promise<string | undefined> {
  const reply = (await receive(page, { type: "flush" })) as { text?: string } | null;
  return reply?.text;
}

test("a result draws under its block, with a NULL set apart", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(result(page).locator("th")).toHaveText(["id", "title"]);
  await expect(result(page).locator("tbody tr")).toHaveCount(3);
  await expect(result(page).locator("tbody tr").nth(1).locator("td").nth(1)).toHaveText("NULL");
  await expect(result(page).locator(".cm-query-null")).toHaveCount(1);
  await expect(result(page)).toContainText("3 rows");
  const block = await page.locator(".cm-line", { hasText: "```" }).last().boundingBox();
  const box = await result(page).boundingBox();
  const after = await page.locator(".cm-line", { hasText: "After" }).boundingBox();
  if (!block || !box || !after) throw new Error("no box");
  expect(box.y).toBeGreaterThanOrEqual(block.y + block.height - 1);
  expect(after.y).toBeGreaterThanOrEqual(box.y + box.height - 1);
});

for (const hideSyntax of [false, true]) {
  test(`a result shows with hidden syntax ${hideSyntax ? "on" : "off"}`, async ({ page }) => {
    await open(page);
    await receive(page, { type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax } });
    await run(page);
    await expect(result(page).locator("tbody tr")).toHaveCount(3);
  });
}

test("a capped result shows its rows and says more wait", async ({ page }) => {
  await open(page, text, { columns: ["n"], rows: Array.from({ length: 1000 }, (_, at) => [String(at)]), truncated: true });
  await run(page);
  await expect(result(page).locator("tbody tr")).toHaveCount(1000);
  await expect(result(page)).toContainText("First 1,000 rows of more");
});

test("a long result scrolls inside itself", async ({ page }) => {
  await open(page, text, { columns: ["n"], rows: Array.from({ length: 200 }, (_, at) => [String(at)]), truncated: false });
  await run(page);
  await expect(result(page).locator("tbody tr")).toHaveCount(200);
  const box = await result(page).boundingBox();
  expect(box?.height).toBeLessThanOrEqual(360);
});

test("the note's text does not change until Insert", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(result(page).locator("tbody tr")).toHaveCount(3);
  await page.waitForTimeout(600);
  expect(await sent(page, "save")).toEqual([]);
  expect((await lines(page)).join("\n")).not.toContain("First");
  await page.locator(".cm-line", { hasText: "After" }).click();
  await page.keyboard.type("x");
  const text = await saved(page);
  expect(text).toContain("x");
  expect(text).not.toContain("First");
});

test("Insert writes a table below the block, as one undo step", async ({ page }) => {
  await open(page);
  await run(page);
  await result(page).getByRole("button", { name: "Insert as Table" }).click();
  await expect(result(page)).toHaveCount(0);
  await expect.poll(() => lines(page)).toContain("| 3 | a\\|b |");
  const after = await lines(page);
  expect(after.indexOf("| id | title |")).toBeGreaterThan(after.lastIndexOf("```"));
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+z");
  await expect.poll(() => lines(page)).not.toContain("| id | title |");
  await expect.poll(async () => (await lines(page)).join("\n")).toBe("---\nconnection: dev\n---\nBefore\n\n```sql\nSELECT * FROM notes;\n```\n\nAfter\n");
});

test("a read-only note offers no Insert", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 640 });
  await open(page);
  await receive(page, { type: "openDocument", id: "B.md", epoch: 2, text, profile: "all", readOnly: "Open in another app" });
  await page.locator(".cm-line").first().waitFor();
  await run(page);
  await expect(result(page).locator("tbody tr")).toHaveCount(3);
  await expect(result(page).getByRole("button", { name: "Insert as Table" })).toHaveCount(0);
  await expect(result(page).getByRole("button", { name: "Copy as CSV" })).toHaveCount(1);
});

test("Copy hands native the CSV, and leaves the note alone", async ({ page }) => {
  await open(page);
  await run(page);
  await result(page).getByRole("button", { name: "Copy as CSV" }).click();
  await expect.poll(() => sent(page, "copyText")).toEqual([{ type: "copyText", text: "id,title\r\n1,First\r\n2,\r\n3,a|b\r\n" }]);
  await expect(result(page)).toHaveCount(1);
  expect(await sent(page, "save")).toEqual([]);
});

test("a failure shows in the result, with nothing to insert or copy", async ({ page }) => {
  await open(page, text, { columns: [], rows: [], truncated: false, failure: "no such table: notes" });
  await run(page);
  await expect(result(page)).toContainText("no such table: notes");
  await expect(result(page).getByRole("button", { name: "Insert as Table" })).toHaveCount(0);
  await expect(result(page).getByRole("button", { name: "Copy as CSV" })).toHaveCount(0);
  await expect(result(page).locator("table")).toHaveCount(0);
});

test("a statement that changes rows says how many", async ({ page }) => {
  await open(page, text, { columns: [], rows: [], truncated: false, affected: 4 });
  await run(page);
  await expect(result(page)).toContainText("4 rows changed");
});

test("Close takes the result away", async ({ page }) => {
  await open(page);
  await run(page);
  await result(page).getByRole("button", { name: "Close" }).click();
  await expect(result(page)).toHaveCount(0);
});

test("running a block again replaces its result", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(result(page)).toHaveCount(1);
  await run(page);
  await expect(result(page).locator("tbody tr")).toHaveCount(3);
  await expect(result(page)).toHaveCount(1);
});

test("each block keeps its own result", async ({ page }) => {
  await open(page, "---\nconnection: dev\n---\n```sql\nSELECT 1;\n```\n\n```sql\nSELECT 2;\n```\n");
  await run(page, "SELECT 1");
  await expect(result(page)).toHaveCount(1);
  await run(page, "SELECT 2");
  await expect(result(page)).toHaveCount(2);
});

test("a click on the line below a result lands on that line", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(result(page).locator("tbody tr")).toHaveCount(3);
  await page.locator(".cm-line", { hasText: "After" }).click();
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  await expect.poll(() => lines(page)).toContain("After!");
});

test("a result follows text typed above it", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(result(page)).toHaveCount(1);
  await page.locator(".cm-line", { hasText: "Before" }).click();
  await page.keyboard.type("more words\n");
  await expect(result(page)).toHaveCount(1);
  const fence = await page.locator(".cm-line", { hasText: "```" }).last().boundingBox();
  const box = await result(page).boundingBox();
  if (!fence || !box) throw new Error("no box");
  expect(box.y).toBeGreaterThanOrEqual(fence.y + fence.height - 1);
});

test("a value in a result can be selected, so it can be copied", async ({ page }) => {
  await open(page);
  await run(page);
  // The schema check draws the block's Run button 400 ms after the note opens, and on a loaded run that
  // can come after the cell was measured and move it, so the drag landed on the fence. The drag waits
  // for the button, then for two reads of the cell's box that agree.
  await page.locator(".cm-query-run").first().waitFor();
  const cell = result(page).locator("td", { hasText: "First" });
  let box = await cell.boundingBox();
  await expect(async () => {
    await page.waitForTimeout(100);
    const again = await cell.boundingBox();
    const same = box !== null && again !== null && box.x === again.x && box.y === again.y && box.width === again.width;
    box = again;
    expect(same).toBe(true);
  }).toPass({ timeout: 5000 });
  if (!box) throw new Error("no box");
  await page.mouse.move(box.x + 6, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  expect(await page.evaluate(() => getSelection()?.toString().trim())).toContain("First");
  await expect(result(page)).toHaveCount(1);
});

test("a run in progress says so, and Esc stops it", async ({ page }) => {
  await open(page, text, three, true);
  await run(page);
  await expect(result(page)).toContainText("Running. Esc stops it.");
  await page.keyboard.press("Escape");
  await expect.poll(() => sent(page, "cancelQuery")).toEqual([{ type: "cancelQuery", connection: "dev" }]);
  await page.evaluate(() => (window as unknown as { __release(value: unknown): void }).__release({ columns: [], rows: [], truncated: false, failure: "Stopped." }));
  await expect(result(page)).toContainText("Stopped.");
});

test("Esc with nothing running stops nothing", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(result(page)).toHaveCount(1);
  await page.locator(".cm-content").focus();
  await page.evaluate(() => document.addEventListener("keydown", (event) => Object.assign(window, { __escTaken: event.defaultPrevented }), { once: true }));
  await page.keyboard.press("Escape");
  expect(await sent(page, "cancelQuery")).toEqual([]);
  await expect(result(page)).toHaveCount(1);
  // Native takes Esc that the page leaves, so the page must leave the key alone.
  expect(await page.evaluate(() => (window as unknown as { __escTaken: boolean }).__escTaken)).toBe(false);
});

test("typing goes on while a run is in progress, and the reply still lands", async ({ page }) => {
  await open(page, text, three, true);
  await run(page);
  await expect(result(page)).toContainText("Running");
  await page.locator(".cm-line", { hasText: "After" }).click();
  await page.keyboard.type("typed");
  await page.evaluate((answer) => (window as unknown as { __release(value: unknown): void }).__release(answer), three);
  await expect(result(page).locator("tbody tr")).toHaveCount(3);
  expect((await lines(page)).join("\n")).toContain("typed");
});

test("a reply for a note that has been left goes nowhere", async ({ page }) => {
  await open(page, text, three, true);
  await run(page);
  await expect(result(page)).toContainText("Running");
  await receive(page, { type: "openDocument", id: "B.md", epoch: 2, text: "Other note\n", profile: "all" });
  await page.locator(".cm-line", { hasText: "Other note" }).waitFor();
  await page.evaluate((answer) => (window as unknown as { __release(value: unknown): void }).__release(answer), three);
  await page.waitForTimeout(200);
  await expect(result(page)).toHaveCount(0);
});

test("the result keeps to neutral hairlines", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(result(page).locator("tbody tr")).toHaveCount(3);
  const border = await result(page).evaluate((element) => getComputedStyle(element).borderTopColor);
  const hairline = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--hairline)";
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  expect(border).toBe(hairline);
});
