import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "AI": the user sees the notes an answer will use, and every quote is checked against them.
const passages = [
  { id: "Plan.md", heading: "Pricing", text: "## Pricing\n\nPricing tiers start at 9." },
  { id: "Team.md", text: "Ada writes the code." },
];

type Sent = { type: string; [key: string]: unknown };

async function open(page: Page, options: { claude?: boolean; found?: unknown[]; context?: unknown[] } = {}): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await page.evaluate(
    ({ found, context }) => {
      const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): Promise<unknown> } } } }).webkit.messageHandlers.margin;
      const original = margin.postMessage;
      margin.postMessage = (message) => {
        const sent = original(message);
        return message.type === "aiAskRead" ? Promise.resolve({ passages: found, context }) : sent;
      };
    },
    { found: options.found ?? passages, context: options.context ?? [] },
  );
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text: "Words\n", profile: "all" });
  const claude = { model: "claude-opus-5-5", rates: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, pricesDate: "2026-10-06" };
  await receive(page, { type: "setAI", enabled: true, ...(options.claude ? { claude } : {}) });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const sheet = (page: Page) => page.getByRole("dialog", { name: "Ask About Notes" });
const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: Sent[] }).__sent.filter((message) => message.type === wanted), type);

async function ask(page: Page, question = "What are the tiers?"): Promise<void> {
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: /^Ask About Notes/ }).click();
  await page.getByRole("textbox", { name: "What do you want to know?" }).fill(question);
  await page.keyboard.press("Enter");
  await expect(sheet(page)).toBeVisible();
}

async function answer(page: Page, text: string): Promise<void> {
  await expect.poll(async () => (await sent(page, "aiRun")).length).toBe(1);
  const run = (await sent(page, "aiRun"))[0]?.run;
  await receive(page, { type: "aiText", run, text });
  await receive(page, { type: "aiDone", run, finish: { kind: "done" } });
}

test("the notes show before anything is sent", async ({ page }) => {
  await open(page);
  await ask(page);
  await expect(sheet(page).getByRole("group", { name: "Plan.md" })).toContainText("Pricing");
  await expect(sheet(page).getByRole("group", { name: "Team.md" })).toBeVisible();
  expect(await sent(page, "aiRun")).toEqual([]);
});

test("a removed note does not go, and a quote from it is not found", async ({ page }) => {
  await open(page);
  await ask(page);
  await sheet(page).getByRole("group", { name: "Team.md" }).getByRole("button", { name: "Remove Team.md" }).click();
  await sheet(page).getByRole("button", { name: "Ask" }).click();
  await answer(page, 'Ada does [[Team]] "Ada writes the code."');
  const [run] = await sent(page, "aiRun");
  expect(run?.text).toBe("Note: Plan.md\nHeading: Pricing\n## Pricing\n\nPricing tiers start at 9.");
  await expect(sheet(page)).toContainText("Not found in note");
});

test("the run sends the question and names a note the rules passed", async ({ page }) => {
  await open(page);
  await ask(page);
  await sheet(page).getByRole("button", { name: "Ask" }).click();
  await answer(page, "The notes do not say.");
  const [run] = await sent(page, "aiRun");
  expect({ command: run?.command, scope: run?.scope, detail: run?.detail, note: run?.note }).toEqual({ command: "ai.ask", scope: "note", detail: "What are the tiers?", note: "Plan.md" });
  expect(run?.text).toBe("Note: Plan.md\nHeading: Pricing\n## Pricing\n\nPricing tiers start at 9.\n\nNote: Team.md\nAda writes the code.");
});

test("a true quote links to its note, and a false one says so", async ({ page }) => {
  await open(page);
  await ask(page);
  await sheet(page).getByRole("button", { name: "Ask" }).click();
  await answer(page, 'Tiers start at 9 [[Plan#Pricing]] "tiers start at 9". They end at 5 [[Plan#Pricing]] "end at 5".');
  const links = sheet(page).getByRole("link", { name: "Plan#Pricing" });
  await expect(links).toHaveCount(2);
  await expect(sheet(page).locator(".ask-missing")).toHaveCount(1);
  await expect(sheet(page).locator(".ask-missing")).toHaveText("Not found in note");
  await links.first().click();
  await expect.poll(() => sent(page, "openWikiLink")).toEqual([{ type: "openWikiLink", target: "Plan#Pricing", create: false }]);
  await expect(sheet(page)).toHaveCount(0);
});

test("protected text goes out as a placeholder", async ({ page }) => {
  const secret = "<!-- margin:protect -->secret<!-- /margin:protect -->";
  await open(page, { found: [{ id: "Plan.md", text: `${secret} and tiers` }] });
  await ask(page);
  await sheet(page).getByRole("button", { name: "Ask" }).click();
  await answer(page, "The notes do not say.");
  expect((await sent(page, "aiRun"))[0]?.text).toBe("Note: Plan.md\n⟦margin-protected-1⟧ and tiers");
});

test("with no notes it says so and sends nothing, even with project instructions", async ({ page }) => {
  await open(page, { found: [], context: [{ title: "Project instructions", words: 3, bytes: 21 }] });
  await ask(page, "zebra");
  await expect(sheet(page)).toContainText("No note matches that.");
  await expect(sheet(page).getByRole("button", { name: "Ask" })).toHaveCount(0);
});

test("removing every note leaves nothing to ask", async ({ page }) => {
  await open(page, { found: passages.slice(0, 1) });
  await ask(page);
  await sheet(page).getByRole("group", { name: "Plan.md" }).getByRole("button", { name: "Remove Plan.md" }).click();
  await expect(sheet(page).getByRole("button", { name: "Ask" })).toBeDisabled();
});

test("with Claude the line shows the notes, the words and the cost", async ({ page }) => {
  await open(page, { claude: true });
  await ask(page);
  await expect(sheet(page)).toContainText("Claude gets 2 notes, 11 words, an estimated cost of under $0.01, before thinking.");
});

test("a run that fails says why", async ({ page }) => {
  await open(page);
  await ask(page);
  await sheet(page).getByRole("button", { name: "Ask" }).click();
  await expect.poll(async () => (await sent(page, "aiRun")).length).toBe(1);
  await receive(page, { type: "aiDone", run: (await sent(page, "aiRun"))[0]?.run, finish: { kind: "failed", reason: "Claude is busy." } });
  await expect(sheet(page)).toContainText("Claude is busy.");
});

test("Esc while writing cancels the run", async ({ page }) => {
  await open(page);
  await ask(page);
  await sheet(page).getByRole("button", { name: "Ask" }).click();
  await expect.poll(async () => (await sent(page, "aiRun")).length).toBe(1);
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect.poll(async () => (await sent(page, "aiCancel")).length).toBe(1);
});
