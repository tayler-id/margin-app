import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "AI": a finding stays only if its quote is in the note, and Enter goes to it.
const note = "# Draft\n\nWe ship in May.\n\nThe bridge is fast.\n";
const finding = (quote: string, title: string, kind = "needsEvidence") => ({ kind, title, quote, explanation: `Why ${title}`, sure: "high" });

let opened = "";

async function open(page: Page, withClaude = false): Promise<void> {
  opened = note;
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text: note, profile: "all" });
  const claude = { model: "claude-opus-5-5", rates: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, pricesDate: "2026-10-06" };
  await receive(page, { type: "setAI", enabled: true, ...(withClaude ? { claude } : {}) });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const proposal = (page: Page) => page.getByRole("region", { name: "AI proposal" });
const panel = (page: Page) => page.getByRole("listbox", { name: "Findings" });
const filter = (page: Page) => page.getByRole("combobox", { name: "Filter findings" });
const runs = (page: Page) => page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent.filter(({ type }) => type === "aiRun"));

async function review(page: Page): Promise<void> {
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Review Draft" }).click();
  await expect(proposal(page)).toBeVisible();
}

async function reply(page: Page, text: string): Promise<void> {
  await receive(page, { type: "aiText", run: 1, text });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
}

const findings = (...rows: unknown[]) => JSON.stringify({ findings: rows });

async function noteText(page: Page): Promise<string> {
  const unsaved = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (unsaved) opened = unsaved.text;
  return opened;
}

test("Review Draft reads the note, and the raw reply never shows", async ({ page }) => {
  await open(page);
  await review(page);
  await expect.poll(() => runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.reviewDraft", scope: "note", text: note.trimEnd() }]);
  await receive(page, { type: "aiText", run: 1, text: '{"findings": [' });
  await expect(proposal(page)).toContainText("Reading the note");
  await expect(proposal(page)).not.toContainText("findings");
});

test("a finding whose quote is not in the note is dropped, and the list says so", async ({ page }) => {
  await open(page);
  await review(page);
  await reply(page, findings(finding("We ship in May", "Which year?", "assumption"), finding("We ship in June", "Made up")));
  await expect(panel(page).getByRole("option")).toHaveCount(1);
  await expect(panel(page).getByRole("option")).toContainText("Which year?");
  await expect(panel(page).getByRole("option")).toContainText("Assumption");
  await expect(panel(page).getByRole("option")).toContainText("Why Which year?");
  await expect(page.locator(".cm-outline-empty")).toHaveText("1 finding dropped, since its quote is not in the note");
  await expect(proposal(page)).toHaveCount(0);
});

test("Enter selects the quote of a kept finding", async ({ page }) => {
  await open(page);
  await review(page);
  await reply(page, findings(finding("We ship in May", "First"), finding("The bridge is fast", "Second")));
  await expect(filter(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(panel(page)).toHaveCount(0);
  await page.keyboard.type("X");
  expect(await noteText(page)).toBe("# Draft\n\nWe ship in May.\n\nX.\n");
});

test("a click goes to a finding too", async ({ page }) => {
  await open(page);
  await review(page);
  await reply(page, findings(finding("We ship in May", "First")));
  await panel(page).getByRole("option").click();
  await page.keyboard.type("Y");
  expect(await noteText(page)).toBe("# Draft\n\nY.\n\nThe bridge is fast.\n");
});

test("the filter narrows the findings", async ({ page }) => {
  await open(page);
  await review(page);
  await reply(page, findings(finding("We ship in May", "First"), finding("The bridge is fast", "Second")));
  await filter(page).fill("sec");
  await expect(panel(page).getByRole("option")).toHaveCount(1);
  await expect(panel(page).getByRole("option")).toContainText("Second");
});

test("Esc closes the list and the note stays as it was", async ({ page }) => {
  await open(page);
  await review(page);
  await reply(page, findings(finding("We ship in May", "First")));
  await filter(page).press("Escape");
  await expect(panel(page)).toHaveCount(0);
  expect(await noteText(page)).toBe(note);
});

test("a finding whose text the user then deleted leaves the list", async ({ page }) => {
  await open(page);
  await review(page);
  await reply(page, findings(finding("We ship in May", "First"), finding("The bridge is fast", "Second")));
  await receive(page, { type: "applyExternalText", id: "A.md", text: "# Draft\n\nThe bridge is fast.\n" });
  await expect(panel(page).getByRole("option")).toHaveCount(1);
  await expect(panel(page).getByRole("option")).toContainText("Second");
});

test("a note with nothing to find says so", async ({ page }) => {
  await open(page);
  await review(page);
  await reply(page, findings());
  await expect(page.locator(".cm-outline-empty")).toHaveText("No findings");
});

test("a reply that is not the promised shape says so", async ({ page }) => {
  await open(page);
  await review(page);
  await reply(page, "Here are my thoughts");
  await expect(proposal(page)).toContainText("Did not parse");
  await expect(panel(page)).toHaveCount(0);
});

test("with Claude the bar comes first, as for any note", async ({ page }) => {
  await open(page, true);
  await review(page);
  await expect(proposal(page)).toContainText("Claude gets this note");
  expect(await runs(page)).toEqual([]);
});

test("the outline still works from the same list", async ({ page }) => {
  await open(page);
  await receive(page, { type: "runCommand", name: "outline" });
  await expect(page.getByRole("listbox", { name: "Headings" }).getByRole("option")).toHaveText(["Draft 8 words"], { useInnerText: true });
});
