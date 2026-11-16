import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.54: Compare with Snapshot… lists the open note's snapshots and shows the note against the
// chosen one, block by block and word by word, with a moved section shown as moved. The page asks
// native with listSnapshots and readSnapshot, which this spec answers.

const day = new Date();
const at = (hour: number, minute: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).toISOString();
const then = ["# Harbour", "The harbour opens at nine every day of the week.", "## Pricing", "Tickets cost five pounds.", "## Hours", "Open from nine until six, closed on Christmas Day and Boxing Day.", "Old line."].join("\n\n");
const now = ["# Harbour", "The harbour opens at ten every day of the week.", "## Hours", "Open from nine until six, closed on Christmas Day and Boxing Day.", "## Pricing", "Tickets cost five pounds.", "A new closing line."].join("\n\n");

async function open(page: Page, snapshots: { name: string; at: string; text?: string; problem?: string }[] = [{ name: "morning.md", at: at(9, 15), text: then }]): Promise<void> {
  await openEditorPage(page);
  await page.evaluate((given) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; name?: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "listSnapshots" && message.type !== "readSnapshot") return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      if (message.type === "listSnapshots") return Promise.resolve({ snapshots: given.map(({ name, at }) => ({ name, at })) });
      const found = given.find((snapshot) => snapshot.name === message.name);
      return Promise.resolve(found?.text !== undefined ? { text: found.text } : { problem: found?.problem ?? "Margin has no such snapshot of this note." });
    };
  }, snapshots);
  await receive(page, { type: "openDocument", id: "Harbour.md", epoch: 1, text: now, profile: "all" });
  await page.locator(".cm-content").focus();
}

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Compare with Snapshot");
  await page.keyboard.press("Enter");
}

const panel = (page: Page) => page.getByRole("region", { name: "Comparison" });
const rows = (page: Page) => panel(page).locator("li");

test("Enter on a snapshot shows its time, the counts, the changed words, and the moved section at both places", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(page.getByRole("listbox", { name: "Snapshots to compare with" }).getByRole("option")).toHaveText(["Today 09:15"]);
  await page.keyboard.press("Enter");
  await expect(panel(page).locator("h2")).toHaveText("Compared with Today 09:15");
  await expect(panel(page).locator(".cm-compare-summary")).toHaveText("1 changed, 1 added, 1 removed, 1 moved");
  await expect(rows(page).locator(".cm-compare-kicker")).toHaveText(["Changed", "Pricing moved down", "Removed", "Moved here", "Moved here", "Added"]);
  await expect(rows(page).nth(0)).toHaveText("1 block the same");
  await expect(rows(page).nth(1).locator("del")).toHaveText(["nine"]);
  await expect(rows(page).nth(1).locator("ins")).toHaveText(["ten"]);
  await expect(rows(page).nth(3)).toHaveText("2 blocks the same");
  expect((await sent(page)).filter((m) => ["listSnapshots", "readSnapshot"].includes((m as { type: string }).type))).toEqual([
    { type: "listSnapshots", id: "Harbour.md" },
    { type: "readSnapshot", id: "Harbour.md", name: "morning.md" },
  ]);
});

test("Esc closes the comparison, a click on a row puts the caret at its block, and an edit closes it too", async ({ page }) => {
  await open(page);
  await run(page);
  await page.keyboard.press("Enter");
  await expect(panel(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await run(page);
  await page.keyboard.press("Enter");
  await rows(page).filter({ hasText: "Moved here" }).first().click();
  await page.keyboard.type("X");
  expect(((await receive(page, { type: "flush" })) as { text: string }).text).toBe(now.replace("## Pricing", "X## Pricing"));
  await expect(panel(page)).toHaveCount(0);
});

test("the removed and added words are drawn neutral, struck through and underlined, and a snapshot that cannot be read says so", async ({ page }) => {
  await open(page, [{ name: "morning.md", at: at(9, 15), text: then }, { name: "bad.md", at: at(8, 0), problem: "That snapshot is not text Margin can read." }]);
  await run(page);
  await page.keyboard.press("Enter");
  const look = await panel(page).evaluate((node) => {
    const removed = getComputedStyle(node.querySelector("del") as Element);
    const added = getComputedStyle(node.querySelector("ins") as Element);
    return { removed: removed.textDecorationLine, added: added.textDecorationLine, weight: added.fontWeight };
  });
  expect(look).toEqual({ removed: "line-through", added: "underline", weight: "600" });
  await page.keyboard.press("Escape");
  await run(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toHaveText("That snapshot is not text Margin can read.");
});
