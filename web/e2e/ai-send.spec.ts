import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "AI": the user sees what leaves the Mac before it leaves.
const text = "# One\n\nFirst section here with some words\n\n# Two\n\nSecond\n";
const claude = { model: "claude-opus-5-5", rates: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, pricesDate: "2026-10-06" };

async function open(page: Page, withClaude: boolean, aiPrepared?: unknown): Promise<void> {
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page, aiPrepared === undefined ? {} : { aiPrepared });
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text, profile: "all" });
  await receive(page, { type: "setAI", enabled: true, ...(withClaude ? { claude } : {}) });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

async function rewrite(page: Page): Promise<void> {
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Rewrite" }).click();
  await expect(proposal(page)).toBeVisible();
}

const proposal = (page: Page) => page.getByRole("region", { name: "AI proposal" });
const runs = (page: Page) => page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent.filter(({ type }) => type === "aiRun"));

test("before Claude gets a section, one line shows the scope, the words and the cost, and nothing has gone", async ({ page }) => {
  await open(page, true);
  await rewrite(page);
  await expect(proposal(page)).toContainText("Claude gets this section, 8 words, an estimated cost of under $0.01, before thinking.");
  expect(await runs(page)).toEqual([]);
});

// M41.19: a command that names its own model is priced as that model, at the rates native sends.
test("a command that names its own model is priced as that model", async ({ page }) => {
  await open(page, true);
  await receive(page, { type: "savedCommands", list: [], models: [{ command: "ai.rewrite", model: "claude-haiku-5-5", rates: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 } }] });
  await rewrite(page);
  await expect(proposal(page)).toContainText("Claude gets this section, 8 words, an estimated cost of about $10.25, before thinking.");
});

test("Cancel on the bar sends nothing and closes it", async ({ page }) => {
  await open(page, true);
  await rewrite(page);
  await proposal(page).getByRole("button", { name: "Cancel" }).click();
  await expect(proposal(page)).toHaveCount(0);
  expect(await runs(page)).toEqual([]);
});

test("Esc on the bar sends nothing either", async ({ page }) => {
  await open(page, true);
  await rewrite(page);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Escape");
  await expect(proposal(page)).toHaveCount(0);
  expect(await runs(page)).toEqual([]);
});

test("Send sends it, and the proposal starts writing", async ({ page }) => {
  await open(page, true);
  await rewrite(page);
  await proposal(page).getByRole("button", { name: "Send" }).click();
  await expect(proposal(page)).toContainText("Writing");
  expect(await runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.rewrite", scope: "section", text: "# One\n\nFirst section here with some words" }]);
});

test("a selection goes to Claude with no bar, since the user chose exactly that text", async ({ page }) => {
  await open(page, true);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+Meta+ArrowRight");
  await rewrite(page);
  await expect(proposal(page)).toContainText("Writing");
  expect(await runs(page)).toHaveLength(1);
});

// M25-P2-2: a selection is exactly what the user chose, until it is the whole note or a long stretch of it.
test("selecting the whole note still shows the bar", async ({ page }) => {
  await open(page, true);
  await page.keyboard.press("Meta+a");
  await rewrite(page);
  await expect(proposal(page)).toContainText("Claude gets this note");
  expect(await runs(page)).toEqual([]);
});

test("a selection over 1,000 words shows the bar", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text: `first\n\n${"word word word word word\n".repeat(300)}`, profile: "all" });
  await receive(page, { type: "setAI", enabled: true, claude });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+Meta+ArrowDown");
  await rewrite(page);
  await expect(proposal(page)).toContainText("Claude gets this selection, 1,500 words");
  expect(await runs(page)).toEqual([]);
});

const instructions = { context: [{ title: "Project instructions", words: 40, bytes: 400000 }] };

test("the bar names the folder's instructions, counts their words and prices them as a cache write", async ({ page }) => {
  await open(page, true, instructions);
  await rewrite(page);
  await expect(proposal(page)).toContainText("Claude gets this section and Project instructions, 48 words, an estimated cost of about $0.50, before thinking.");
  expect(await runs(page)).toEqual([]);
});

// D25: before Claude gets more than the selection, the bar shows.
test("a short selection shows the bar when instructions would go with it", async ({ page }) => {
  await open(page, true, instructions);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+Meta+ArrowRight");
  await rewrite(page);
  await expect(proposal(page)).toContainText("Claude gets this selection and Project instructions");
  expect(await runs(page)).toEqual([]);
});

test("a note kept out of AI says why and sends nothing, on either provider", async ({ page }) => {
  for (const withClaude of [true, false]) {
    await open(page, withClaude, { refusal: "Private is kept out of AI by .margin/ai.json.", context: [] });
    await rewrite(page);
    await expect(proposal(page)).toContainText("Private is kept out of AI by .margin/ai.json.");
    await expect(proposal(page).getByRole("button", { name: "Send" })).toHaveCount(0);
    expect(await runs(page)).toEqual([]);
  }
});

test("when native does not answer, the run stops and sends nothing", async ({ page }) => {
  await open(page, true, "not a reply");
  await rewrite(page);
  await expect(proposal(page)).toContainText("Margin could not check this folder's AI rules.");
  expect(await runs(page)).toEqual([]);
});

test("on this Mac there is no bar, and the proposal says the text stays", async ({ page }) => {
  await open(page, false);
  await rewrite(page);
  await expect(proposal(page)).toContainText("Stays on this Mac");
  expect(await runs(page)).toHaveLength(1);
});

test("after a Claude run the tokens and estimated cost show, with the price table's date", async ({ page }) => {
  await open(page, true);
  await rewrite(page);
  await proposal(page).getByRole("button", { name: "Send" }).click();
  await receive(page, { type: "aiText", run: 1, text: "# One\n\nFirst section here with fewer words" });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" }, usage: { input: 1200, output: 300, cacheRead: 100, cacheWrite: 0 } });
  await expect(proposal(page)).toContainText("1,300 tokens in, 300 out, about $0.01. An estimate from prices of 2026-10-06.");
});

test("tokens written to Claude's cache count as tokens in, at the write price", async ({ page }) => {
  await open(page, true);
  await rewrite(page);
  await proposal(page).getByRole("button", { name: "Send" }).click();
  await receive(page, { type: "aiText", run: 1, text: "# One\n\nFirst section here with fewer words" });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" }, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 100000 } });
  await expect(proposal(page)).toContainText("100,000 tokens in, 0 out, about $0.50.");
});

test("a large run shows dollars and cents", async ({ page }) => {
  await open(page, true);
  await rewrite(page);
  await proposal(page).getByRole("button", { name: "Send" }).click();
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" }, usage: { input: 100000, output: 50000, cacheRead: 0, cacheWrite: 0 } });
  await expect(proposal(page)).toContainText("100,000 tokens in, 50,000 out, about $1.40.");
});

test("a Claude proposal never says it stayed on this Mac", async ({ page }) => {
  await open(page, true);
  await rewrite(page);
  await proposal(page).getByRole("button", { name: "Send" }).click();
  await expect(proposal(page)).not.toContainText("Stays on this Mac");
});

// M25-P3-2: the estimate counted the note alone, leaving out the instructions native writes, and said nothing of thinking.
test("the estimate counts what native adds to the run and says it comes before thinking", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text, profile: "all" });
  await receive(page, { type: "setAI", enabled: true, claude: { ...claude, promptBytes: 400000 } });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  await rewrite(page);
  await expect(proposal(page)).toContainText("Claude gets this section, 8 words, an estimated cost of about $0.40, before thinking.");
  expect(await runs(page)).toEqual([]);
});
