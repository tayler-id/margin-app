import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "AI": each file in .margin/commands is a palette command.
const haiku = { id: "ai.saved.Haiku.md", title: "Make a Haiku" };
const broken = { id: "ai.saved.Bad.md", title: "Bad.md (broken)", problem: "Bad.md needs a # title on its first line." };

async function open(page: Page, ai = true): Promise<void> {
  await page.setViewportSize({ width: 700, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text: "Some words here\n", profile: "all" });
  await receive(page, { type: "setAI", enabled: ai });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const palette = (page: Page) => page.getByRole("dialog", { name: "Commands" });
const row = (page: Page, title: string) => palette(page).locator(".palette-row", { hasText: title });
const proposal = (page: Page) => page.getByRole("region", { name: "AI proposal" });
const runs = (page: Page) => page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent.filter(({ type }) => type === "aiRun"));

test("a saved command shows in ⌘J and runs by its id on what the caret reads", async ({ page }) => {
  await open(page);
  await receive(page, { type: "savedCommands", list: [haiku] });
  await page.keyboard.press("Meta+j");
  await row(page, "Make a Haiku").click();
  await expect(proposal(page)).toBeVisible();
  await expect.poll(() => runs(page)).toEqual([{ type: "aiRun", run: 1, command: "ai.saved.Haiku.md", scope: "note", text: "Some words here" }]);
});

test("a new list replaces the old one", async ({ page }) => {
  await open(page);
  await receive(page, { type: "savedCommands", list: [haiku] });
  await receive(page, { type: "savedCommands", list: [] });
  await page.keyboard.press("Meta+j");
  await expect(palette(page)).toBeVisible();
  await expect(row(page, "Make a Haiku")).toHaveCount(0);
});

test("with AI off, a saved command does not show", async ({ page }) => {
  await open(page, false);
  await receive(page, { type: "savedCommands", list: [haiku] });
  await receive(page, { type: "showPalette" });
  await expect(palette(page)).toBeVisible();
  await expect(row(page, "Make a Haiku")).toHaveCount(0);
});

test("a broken file shows its reason and sends nothing", async ({ page }) => {
  await open(page);
  await receive(page, { type: "savedCommands", list: [broken] });
  await page.keyboard.press("Meta+j");
  await row(page, "Bad.md (broken)").click();
  await expect(proposal(page)).toContainText("Bad.md needs a # title on its first line.");
  expect(await runs(page)).toEqual([]);
});

// Native reads keybindings.json first and the folder after it, so the key waits for its row.
test("a key the user bound to a saved command runs it", async ({ page }) => {
  await open(page);
  await receive(page, { type: "bindings", bindings: { "ai.saved.Haiku.md": [{ key: "h", mods: ["cmd", "alt"] }] } });
  await receive(page, { type: "savedCommands", list: [haiku] });
  await page.keyboard.press("Meta+Alt+h");
  await expect(proposal(page)).toBeVisible();
  await expect.poll(async () => (await runs(page)).length).toBe(1);
});
