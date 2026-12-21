import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "AI": a checklist runs over the draft, and each item passes, fails or cannot be told.
const note = "# Draft\n\nWe ship in May.\n";
const list = "- Names a date\n- Names a price\n";

type Sent = { type: string; [key: string]: unknown };

async function open(page: Page, options: { claude?: boolean; refused?: boolean; list?: string } = {}): Promise<void> {
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page, { noteIds: ["A.md", "Checklists/Launch.md", "Style.md"] });
  await page.evaluate(
    ({ list, refused }) => {
      const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; ids?: string[] }): Promise<unknown> } } } }).webkit.messageHandlers.margin;
      const original = margin.postMessage;
      margin.postMessage = (message) => {
        const sent = original(message);
        if (message.type !== "aiAcrossRead") return sent;
        const id = message.ids?.[0] ?? "";
        return Promise.resolve({ context: [], notes: [refused ? { id, problem: "Style.md is kept out of AI." } : { id, text: list, digest: "d" }] });
      };
    },
    { list: options.list ?? list, refused: options.refused ?? false },
  );
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text: note, profile: "all" });
  const claude = { model: "claude-opus-5-5", rates: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, pricesDate: "2026-10-06" };
  await receive(page, { type: "setAI", enabled: true, ...(options.claude ? { claude } : {}) });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const proposal = (page: Page) => page.getByRole("region", { name: "AI proposal" });
const chooser = (page: Page) => page.getByRole("listbox", { name: "Notes" });
const checks = (page: Page) => page.getByRole("listbox", { name: "Checks" });
const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: Sent[] }).__sent.filter((message) => message.type === wanted), type);

async function choose(page: Page, id: string): Promise<void> {
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Check Against" }).click();
  await chooser(page).getByRole("option", { name: id }).click();
}

const row = (item: string, status: string, quote: string) => ({ item, status, quote, explanation: `Why ${item}` });

async function reply(page: Page, ...rows: unknown[]): Promise<void> {
  await expect(proposal(page)).toBeVisible();
  await expect.poll(async () => (await sent(page, "aiRun")).length).toBe(1);
  await receive(page, { type: "aiText", run: 1, text: JSON.stringify({ checks: rows }) });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
}

test("the chooser lists the folder's notes, without the open one", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Check Against" }).click();
  await expect(chooser(page).getByRole("option")).toHaveText(["Checklists/Launch.md", "Style.md"]);
});

test("the checklist's text goes with the run, and the draft is what it reads", async ({ page }) => {
  await open(page);
  await choose(page, "Style.md");
  await expect.poll(() => sent(page, "aiRun")).toEqual([{ type: "aiRun", run: 1, command: "ai.checkAgainst", scope: "note", text: note.trimEnd(), detail: list }]);
});

test("a passage marked protected in the checklist does not go", async ({ page }) => {
  await open(page, { list: "- Names a date\n<!-- margin:protect -->Internal price<!-- /margin:protect -->\n" });
  await choose(page, "Style.md");
  await expect.poll(async () => (await sent(page, "aiRun"))[0]?.detail).toBe("- Names a date\n(protected)\n");
});

test("an item passing, failing and unsure each show as such", async ({ page }) => {
  await open(page);
  await choose(page, "Style.md");
  await reply(page, row("Names a date", "pass", "ship in May"), row("Names a price", "fail", ""), row("Fits the tone", "cannotTell", ""));
  await expect(checks(page).getByRole("option")).toHaveCount(3);
  await expect(checks(page).getByRole("option").nth(0)).toContainText("Pass");
  await expect(checks(page).getByRole("option").nth(0)).toContainText("Names a date");
  await expect(checks(page).getByRole("option").nth(1)).toContainText("Fail");
  await expect(checks(page).getByRole("option").nth(2)).toContainText("Cannot tell");
});

test("a quote that is not in the note turns the item into Cannot tell", async ({ page }) => {
  await open(page);
  await choose(page, "Style.md");
  await reply(page, row("Names a date", "pass", "ship in June"));
  await expect(checks(page).getByRole("option")).toContainText("Cannot tell");
});

test("Enter on an item with a quote selects it, and one without keeps the list open", async ({ page }) => {
  await open(page);
  await choose(page, "Style.md");
  await reply(page, row("Names a price", "fail", ""), row("Names a date", "pass", "ship in May"));
  await page.getByRole("combobox", { name: "Filter checks" }).press("Enter");
  await expect(checks(page)).toBeVisible();
  await page.getByRole("combobox", { name: "Filter checks" }).press("ArrowDown");
  await page.getByRole("combobox", { name: "Filter checks" }).press("Enter");
  await expect(checks(page)).toHaveCount(0);
  await page.keyboard.type("Z");
  const flushed = (await receive(page, { type: "flush" })) as { text: string };
  expect(flushed.text).toBe("# Draft\n\nWe Z.\n");
});

test("a checklist kept out of AI says why and sends nothing", async ({ page }) => {
  await open(page, { refused: true });
  await choose(page, "Style.md");
  await expect(proposal(page)).toContainText("Style.md is kept out of AI.");
  expect(await sent(page, "aiRun")).toEqual([]);
});

test("with Claude the bar names the checklist and counts it", async ({ page }) => {
  await open(page, { claude: true });
  await choose(page, "Style.md");
  await expect(proposal(page)).toContainText("Claude gets this note and Style.md, 14 words");
});

test("a reply that is not the promised shape says so", async ({ page }) => {
  await open(page);
  await choose(page, "Style.md");
  await expect(proposal(page)).toBeVisible();
  await expect.poll(async () => (await sent(page, "aiRun")).length).toBe(1);
  await receive(page, { type: "aiText", run: 1, text: "It looks fine" });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
  await expect(proposal(page)).toContainText("Did not parse");
});

test("Esc leaves the chooser with nothing sent", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Check Against" }).click();
  await page.getByRole("combobox", { name: "Choose a note to check against" }).press("Escape");
  await expect(chooser(page)).toHaveCount(0);
  expect(await sent(page, "aiRun")).toEqual([]);
});
