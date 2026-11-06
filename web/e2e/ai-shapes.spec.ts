import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "AI": a reply that must have a shape is checked before the user is offered it.
const prose = "# Team\n\nAda writes code and Grace reviews it.\n";
const code = "# Notes\n\n```js\nconst two = 1 + 1;\n```\n\nAfter it\n";

let opened = "";

async function open(page: Page, text = prose, aiPrepared?: unknown): Promise<void> {
  opened = text;
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page, aiPrepared === undefined ? {} : { aiPrepared });
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text, profile: "all" });
  await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const proposal = (page: Page) => page.getByRole("region", { name: "AI proposal" });

async function command(page: Page, title: string): Promise<void> {
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: title }).click();
  await expect(proposal(page)).toBeVisible();
}

async function reply(page: Page, text: string, run = 1): Promise<void> {
  await receive(page, { type: "aiText", run, text });
  await receive(page, { type: "aiDone", run, finish: { kind: "done" } });
}

async function noteText(page: Page): Promise<string> {
  const unsaved = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (unsaved) opened = unsaved.text;
  return opened;
}

const runs = (page: Page) => page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent.filter(({ type }) => type === "aiRun"));
const accept = (page: Page) => proposal(page).getByRole("button", { name: "Accept All" }).click();

test("Prose to Table offers a table that parses, over what it read", async ({ page }) => {
  await open(page);
  await command(page, "Prose to Table");
  await reply(page, "# Team\n\n| Who | Does |\n| --- | --- |\n| Ada | Writes code |\n| Grace | Reviews it |\n");
  await expect(proposal(page)).toContainText("Proposal");
  await expect(proposal(page)).not.toContainText("Did not parse");
  expect(await noteText(page)).toBe(prose);
  await accept(page);
  expect(await noteText(page)).toBe("# Team\n\n| Who | Does |\n| --- | --- |\n| Ada | Writes code |\n| Grace | Reviews it |\n");
});

test("a name the table lost is flagged, and Accept All leaves it for the user", async ({ page }) => {
  await open(page);
  await command(page, "Prose to Table");
  await reply(page, "# Team\n\n| Who | Does |\n| --- | --- |\n| Ada | Writes code |\n");
  await expect(proposal(page)).toContainText("Name changed");
  await accept(page);
  expect(await noteText(page)).toBe(prose);
});

test("Prose to Table says when a reply is not a table", async ({ page }) => {
  await open(page);
  await command(page, "Prose to Table");
  await reply(page, "# Team\n\nAda writes, Grace reviews.");
  await expect(proposal(page)).toContainText("Did not parse");
  expect(await noteText(page)).toBe(prose);
});

test("Prose to Checklist offers a task list that parses", async ({ page }) => {
  await open(page);
  await command(page, "Prose to Checklist");
  await reply(page, "- [ ] Team\n- [ ] Ada writes code\n- [ ] Grace reviews it\n");
  await expect(proposal(page)).toContainText("Proposal");
  await accept(page);
  expect(await noteText(page)).toBe("- [ ] Team\n- [ ] Ada writes code\n- [ ] Grace reviews it\n");
});

test("Prose to Checklist says when a line is not a task", async ({ page }) => {
  await open(page);
  await command(page, "Prose to Checklist");
  await reply(page, "- [ ] Write the code\nThen review it\n");
  await expect(proposal(page)).toContainText("Did not parse");
});

test("Prose to Diagram keeps the prose and lands a real diagram below it", async ({ page }) => {
  await open(page);
  await command(page, "Prose to Diagram");
  await reply(page, "```mermaid\ngraph TD\n  Ada --> Grace\n```\n");
  await expect(proposal(page)).toContainText("Proposal");
  await expect(proposal(page)).not.toContainText("Did not parse");
  await accept(page);
  expect(await noteText(page)).toBe("# Team\n\nAda writes code and Grace reviews it.\n\n```mermaid\ngraph TD\n  Ada --> Grace\n```\n");
});

test("Prose to Diagram says when Mermaid cannot read the reply", async ({ page }) => {
  await open(page);
  await command(page, "Prose to Diagram");
  await reply(page, "```mermaid\ngraph TD\n  Ada -->\n```\n");
  await expect(proposal(page)).toContainText("Did not parse");
});

test("the usage still shows when a reply did not parse", async ({ page }) => {
  await open(page);
  await command(page, "Prose to Diagram");
  await receive(page, { type: "aiText", run: 1, text: "A sentence" });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
  await expect(proposal(page)).toContainText("Did not parse");
  await expect(proposal(page)).toContainText("Stays on this Mac");
});

test("a reply that ended early is not called a parse failure", async ({ page }) => {
  await open(page);
  await command(page, "Prose to Table");
  await receive(page, { type: "aiText", run: 1, text: "| Who" });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "failed", reason: "Claude is busy." } });
  await expect(proposal(page)).toContainText("Claude is busy.");
  await expect(proposal(page)).not.toContainText("Did not parse");
});

test("Explain reads the code block at the caret and shows its reply in a popover", async ({ page }) => {
  await open(page, code);
  for (let at = 0; at < 3; at += 1) await page.keyboard.press("ArrowDown");
  await command(page, "Explain");
  await expect.poll(() => runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.explain", scope: "section", text: "```js\nconst two = 1 + 1;\n```" }]);
  await reply(page, "It adds one and one.");
  const popover = page.locator(".cm-tooltip.cm-proposal-popover");
  await expect(popover).toContainText("Explanation");
  await expect(popover).toContainText("It adds one and one.");
  await expect(popover.getByRole("button", { name: "Insert" })).toBeVisible();
  await expect(popover.getByRole("button", { name: "Accept change 1" })).toHaveCount(0);
  expect(await noteText(page)).toBe(code);
  await popover.getByRole("button", { name: "Insert" }).click();
  await expect(proposal(page)).toHaveCount(0);
  expect(await noteText(page)).toBe("# Notes\n\n```js\nconst two = 1 + 1;\n```\n\nIt adds one and one.\n\nAfter it\n");
});

test("Explain reads the equation at the caret", async ({ page }) => {
  await open(page, "Mass is $E = mc^2$ here\n");
  for (let at = 0; at < 12; at += 1) await page.keyboard.press("ArrowRight");
  await command(page, "Explain");
  await expect.poll(() => runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.explain", scope: "section", text: "$E = mc^2$" }]);
});

test("Close and Esc leave the note as it was", async ({ page }) => {
  await open(page, code);
  for (let at = 0; at < 3; at += 1) await page.keyboard.press("ArrowDown");
  await command(page, "Explain");
  await reply(page, "It adds one and one.");
  await proposal(page).getByRole("button", { name: "Close" }).click();
  await expect(proposal(page)).toHaveCount(0);
  await command(page, "Explain");
  await reply(page, "It adds one and one.", 2);
  await page.keyboard.press("Escape");
  await expect(proposal(page)).toHaveCount(0);
  expect(await noteText(page)).toBe(code);
});

test("a reply with nothing in it offers nothing to insert", async ({ page }) => {
  await open(page, code);
  for (let at = 0; at < 3; at += 1) await page.keyboard.press("ArrowDown");
  await command(page, "Explain");
  await reply(page, "  ");
  await expect(proposal(page).getByRole("button", { name: "Close" })).toBeVisible();
  await expect(proposal(page).getByRole("button", { name: "Insert" })).toHaveCount(0);
});

test("with the caret outside any block, Explain says so and sends nothing", async ({ page }) => {
  await open(page, code);
  await command(page, "Explain");
  await expect(proposal(page)).toContainText("Put the caret in a code block or equation.");
  expect(await runs(page)).toEqual([]);
});

test("the Send bar for a code block says what goes", async ({ page }) => {
  await open(page, code);
  await receive(page, { type: "setAI", enabled: true, claude: { model: "claude-opus-5-5", rates: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, pricesDate: "2026-10-06" } });
  for (let at = 0; at < 3; at += 1) await page.keyboard.press("ArrowDown");
  await command(page, "Explain");
  await expect(proposal(page)).toContainText("Claude gets this code block, ");
  expect(await runs(page)).toEqual([]);
});
