import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "AI": a note that depends on a changed note shows up, and Propose Update reviews it like any change across notes.
const rows = [
  { id: "Plan.md", target: "Spec", dependency: "Spec.md", state: "changed" },
  { id: "Old.md", target: "Gone", state: "missing" },
];

type Sent = { type: string; [key: string]: unknown };

async function open(page: Page, found: unknown[] = rows, spec = "Ships in June\n"): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await page.evaluate(
    ({ found, spec }) => {
      const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; ids?: string[] }): Promise<unknown> } } } }).webkit.messageHandlers.margin;
      const original = margin.postMessage;
      const notes: Record<string, object> = { "Spec.md": { text: spec, digest: "ds" }, "Plan.md": { text: "Ships in May\n", digest: "dp" } };
      margin.postMessage = (message) => {
        const sent = original(message);
        if (message.type === "aiDependsRead") return Promise.resolve({ rows: found });
        if (message.type === "aiAcrossRead") return Promise.resolve({ context: [], notes: (message.ids ?? []).map((id) => ({ id, ...notes[id] })) });
        if (message.type === "aiAcrossApply") return Promise.resolve({ applied: ["Plan.md"], held: [] });
        return sent;
      };
    },
    { found, spec },
  );
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text: "Words\n", profile: "all" });
  await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const list = (page: Page) => page.getByRole("listbox", { name: "Notes to review" });
const sheet = (page: Page) => page.getByRole("dialog", { name: "Change Across Notes" });
const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: Sent[] }).__sent.filter((message) => message.type === wanted), type);

async function needsReview(page: Page): Promise<void> {
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Notes Needing Review" }).click();
}

test("a changed and a missing dependency each show as such", async ({ page }) => {
  await open(page);
  await needsReview(page);
  await expect(list(page).getByRole("option")).toHaveCount(2);
  await expect(list(page).getByRole("option").nth(0)).toContainText("Changed");
  await expect(list(page).getByRole("option").nth(0)).toContainText("Plan.md");
  await expect(list(page).getByRole("option").nth(0)).toContainText("Propose an update from Spec");
  await expect(list(page).getByRole("option").nth(1)).toContainText("Missing");
  await expect(list(page).getByRole("option").nth(1)).toContainText("Gone is not in this folder");
});

test("with nothing to review it says so", async ({ page }) => {
  await open(page, []);
  await needsReview(page);
  await expect(page.locator(".cm-outline-empty")).toHaveText("No notes need review");
});

test("Propose Update opens the review for that note, carrying what it depends on", async ({ page }) => {
  await open(page);
  await needsReview(page);
  await page.getByRole("combobox", { name: "Filter notes" }).press("Enter");
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page)).toContainText("Update from Spec");
  await expect.poll(async () => (await sent(page, "aiRun")).length).toBe(1);
  const [run] = await sent(page, "aiRun");
  expect({ command: run?.command, note: run?.note, text: run?.text, detail: run?.detail }).toEqual({
    command: "ai.across",
    note: "Plan.md",
    text: "Ships in May\n",
    detail: "Update this note so it agrees with Spec. Change only what disagrees. Here is Spec:\n\nShips in June\n",
  });
  await receive(page, { type: "aiText", run: run?.run, text: "Ships in June" });
  await receive(page, { type: "aiDone", run: run?.run, finish: { kind: "done" } });
  await sheet(page).getByRole("button", { name: "Accept change 1" }).click();
  await sheet(page).getByRole("button", { name: "Apply 1 change" }).click();
  await expect(sheet(page)).toContainText("Changed 1 note.");
  const [apply] = await sent(page, "aiAcrossApply");
  expect((apply?.edits as { id: string; text: string }[]).map(({ id, text }) => [id, text])).toEqual([["Plan.md", "Ships in June\n"]]);
});

test("a passage marked protected in the other note does not go", async ({ page }) => {
  await open(page, rows, "Ships in June\n<!-- margin:protect -->Client name<!-- /margin:protect -->\n");
  await needsReview(page);
  await page.getByRole("combobox", { name: "Filter notes" }).press("Enter");
  await expect.poll(async () => (await sent(page, "aiRun"))[0]?.detail).toBe("Update this note so it agrees with Spec. Change only what disagrees. Here is Spec:\n\nShips in June\n(protected)\n");
});

test("a missing dependency offers nothing to do", async ({ page }) => {
  await open(page, rows.slice(1));
  await needsReview(page);
  await page.getByRole("combobox", { name: "Filter notes" }).press("Enter");
  await expect(list(page)).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
});

test("with Claude the bar names what the note depends on", async ({ page }) => {
  await open(page);
  await receive(page, { type: "setAI", enabled: true, claude: { model: "claude-opus-5-5", rates: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, pricesDate: "2026-10-06" } });
  await needsReview(page);
  await page.getByRole("combobox", { name: "Filter notes" }).press("Enter");
  await expect(sheet(page)).toContainText("Claude gets 1 note and Spec.md, 6 words");
  expect(await sent(page, "aiRun")).toEqual([]);
});
