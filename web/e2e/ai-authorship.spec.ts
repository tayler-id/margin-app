import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// D26: accepted AI text is recorded beside the note, never in it.
const note = "one two three four five\n";

async function open(page: Page, extra: Record<string, unknown> = {}): Promise<void> {
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text: note, profile: "all", ...extra });
  await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const proposal = (page: Page) => page.getByRole("region", { name: "AI proposal" });

async function rewrite(page: Page, text: string): Promise<void> {
  await page.keyboard.press("Meta+a");
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Rewrite" }).click();
  await expect(proposal(page)).toBeVisible();
  await receive(page, { type: "aiText", run: 1, text });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
  await proposal(page).getByRole("button", { name: "Accept change 1" }).click();
}

/** Selects `word` in the editor with the mouse. */
async function select(page: Page, word: string): Promise<void> {
  const box = await page.evaluate((target) => {
    const walker = document.createTreeWalker(document.querySelector(".cm-content") as Node, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(target) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + target.length);
      const { left, right, top, bottom } = range.getBoundingClientRect();
      return { left, right, y: (top + bottom) / 2 };
    }
    throw new Error(`no ${target}`);
  }, word);
  await page.mouse.move(box.left + 0.5, box.y);
  await page.mouse.down();
  await page.mouse.move(box.right - 0.5, box.y, { steps: 5 });
  await page.mouse.up();
}

async function paste(page: Page, text: string): Promise<void> {
  await page.evaluate((pasted) => {
    const data = new DataTransfer();
    data.setData("text/plain", pasted);
    document.querySelector(".cm-content")?.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
  }, text);
}

interface Flushed {
  text: string;
  authorship?: { from: number; to: number; quote: string; source: { kind: string; provider?: string; model?: string; at?: string } }[];
}

const flushed = async (page: Page) => (await receive(page, { type: "flush" })) as Flushed;
const read = (reply: Flushed) => reply.authorship?.map(({ quote, source }) => [source.kind, quote]);

test("an accepted hunk reads ai, a retyped word you, and pasted text unknown", async ({ page }) => {
  await open(page);
  await rewrite(page, "one dos tres cuatro five");
  expect(read(await flushed(page))).toEqual([["ai", "dos tres cuatro"]]);
  await select(page, "tres");
  await page.keyboard.type("TRES");
  await select(page, "cuatro");
  await paste(page, "pasted");
  const reply = await flushed(page);
  expect(reply.text).toBe("one dos TRES pasted five\n");
  expect(read(reply)).toEqual([["ai", "dos "], ["you", "TRES"], ["ai", " "], ["unknown", "pasted"]]);
  await receive(page, { type: "showAuthorship", shown: true });
  await expect(page.locator(".cm-ai-text")).toHaveCount(2);
  await expect(page.locator(".cm-ai-text", { hasText: "TRES" })).toHaveCount(0);
  await expect(page.locator(".cm-ai-text", { hasText: "pasted" })).toHaveCount(0);
});

test("on this Mac the record names the on-device model and when", async ({ page }) => {
  await open(page);
  await rewrite(page, "one dos three four five");
  const span = (await flushed(page)).authorship?.[0];
  expect(span?.source).toMatchObject({ kind: "ai", provider: "onDevice", model: "SystemLanguageModel" });
  expect(span?.source.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
});

test("with Claude the record names the model", async ({ page }) => {
  await open(page);
  await receive(page, { type: "setAI", enabled: true, claude: { model: "claude-opus-5-5", rates: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, pricesDate: "2026-10-06" } });
  await page.keyboard.press("Meta+a");
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Rewrite" }).click();
  await proposal(page).getByRole("button", { name: "Send" }).click();
  await receive(page, { type: "aiText", run: 1, text: "one dos three four five" });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
  await proposal(page).getByRole("button", { name: "Accept change 1" }).click();
  expect((await flushed(page)).authorship?.[0]?.source).toMatchObject({ kind: "ai", provider: "claude", model: "claude-opus-5-5" });
});

test("a save carries the record, and the text it saves has none of it", async ({ page }) => {
  await open(page);
  await rewrite(page, "one dos three four five");
  await expect.poll(async () => page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent.filter(({ type }) => type === "save").length), { timeout: 8000 }).toBeGreaterThan(0);
  const save = await page.evaluate(() => (window as unknown as { __sent: { type: string; text: string; authorship?: unknown[] }[] }).__sent.findLast(({ type }) => type === "save"));
  expect(save?.text).toBe("one dos three four five\n");
  expect(save?.authorship).toHaveLength(1);
});

test("closing a note hands native its record with the unsaved text", async ({ page }) => {
  await open(page);
  await rewrite(page, "one dos three four five");
  const reply = (await receive(page, { type: "closeDocument", id: "A.md" })) as Flushed;
  expect(read(reply)).toEqual([["ai", "dos"]]);
});

test("a note with no AI text saves no record", async ({ page }) => {
  await open(page);
  await page.keyboard.type("typed ");
  const reply = await flushed(page);
  expect(reply.authorship).toBeUndefined();
});

test("a record from the file shows, moved to where its text now sits", async ({ page }) => {
  const stored = { from: 0, to: 3, quote: "two", source: { kind: "ai", provider: "onDevice", model: "SystemLanguageModel", at: "2026-11-06T12:00:00.000Z" } };
  await open(page, { authorship: [stored] });
  await receive(page, { type: "showAuthorship", shown: true });
  await expect(page.locator(".cm-ai-text")).toHaveText("two");
});

test("an edit outside Margin keeps a span it moved and drops one it removed", async ({ page }) => {
  await open(page);
  await rewrite(page, "one dos three four five");
  await receive(page, { type: "flush" });
  await receive(page, { type: "saveReport", epoch: 1, version: 1, outcome: "written" });
  await receive(page, { type: "showAuthorship", shown: true });
  await receive(page, { type: "applyExternalText", id: "A.md", text: "one three dos four five\n" });
  await expect(page.locator(".cm-ai-text")).toHaveText("dos");
  await receive(page, { type: "applyExternalText", id: "A.md", text: "one three four five\n" });
  await expect(page.locator(".cm-ai-text")).toHaveCount(0);
});

test("Show Authorship dims AI text with the secondary label color, and turns off", async ({ page }) => {
  await open(page);
  await rewrite(page, "one dos three four five");
  await expect(page.locator(".cm-ai-text")).toHaveCount(0);
  await receive(page, { type: "showAuthorship", shown: true });
  const dimmed = page.locator(".cm-ai-text");
  await expect(dimmed).toHaveText("dos");
  const colors = await dimmed.evaluate((node) => {
    const probe = document.body.appendChild(document.createElement("span"));
    probe.style.color = "var(--secondary-label)";
    return [getComputedStyle(node).color, getComputedStyle(probe).color];
  });
  expect(colors[0]).toBe(colors[1]);
  await receive(page, { type: "showAuthorship", shown: false });
  await expect(dimmed).toHaveCount(0);
});

test("Show Authorship stays on from note to note", async ({ page }) => {
  await open(page);
  await receive(page, { type: "showAuthorship", shown: true });
  const stored = { from: 0, to: 3, quote: "Two", source: { kind: "ai", provider: "onDevice", model: "SystemLanguageModel", at: "2026-11-06T12:00:00.000Z" } };
  await receive(page, { type: "openDocument", id: "B.md", epoch: 2, text: "Two words\n", profile: "all", authorship: [stored] });
  await expect(page.locator(".cm-ai-text")).toHaveText("Two");
});
