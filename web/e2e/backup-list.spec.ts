import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.271: Browse Backups… lists the backups, then the chosen one's notes, and Enter puts a note
// back. The page asks native, which this spec answers.

const day = new Date();
const at = (days: number, hour: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate() - days, hour, 30).toISOString();
const backups = [
  { name: "newest", at: at(0, 10), files: 412 },
  { name: "older", at: at(1, 9), files: 1 },
];

async function open(page: Page, given: unknown[] = backups): Promise<void> {
  await openEditorPage(page);
  await page.evaluate((list) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; name?: string; path?: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (!["listBackups", "listBackupNotes", "restoreFromBackup", "showBackup"].includes(message.type)) return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      if (message.type === "listBackups") return Promise.resolve({ backups: list });
      if (message.type === "listBackupNotes") {
        if (message.name === "older") return Promise.resolve({ problem: "Margin has no such backup." });
        return Promise.resolve({ notes: [{ path: "Projects/Plan.md", state: "changed" }, { path: "Gone.md", state: "gone" }, { path: "Same.md", state: "same" }] });
      }
      if (message.type === "restoreFromBackup") return Promise.resolve({ said: `Restored ${message.path}.`, failed: false });
      return Promise.resolve(null);
    };
  }, given);
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text: "# Draft\n", profile: "all" });
  await page.locator(".cm-content").focus();
}

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Browse Backups");
  await page.keyboard.press("Enter");
}

const backupList = (page: Page) => page.getByRole("listbox", { name: "Backups" });
const noteList = (page: Page) => page.getByRole("listbox", { name: "Notes in the backup" });
const of = async (page: Page, type: string) => (await sent(page)).filter((m) => (m as { type: string }).type === type);

test("the backups show newest first by day and time with their files, and Enter lists the chosen one's notes", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(page.getByRole("combobox", { name: "Filter backups" })).toBeFocused();
  const rows = backupList(page).getByRole("option");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Today 10:30");
  await expect(rows.nth(0).locator(".cm-list-detail")).toHaveText("412 files");
  await expect(rows.nth(1).locator(".cm-list-detail")).toHaveText("1 file");
  await page.keyboard.press("Enter");
  await expect(backupList(page)).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Filter the backup's notes" })).toBeFocused();
  const notes = noteList(page).getByRole("option");
  await expect(notes).toHaveCount(3);
  await expect(notes.nth(0)).toContainText("Projects/Plan");
  await expect(notes.locator(".cm-list-detail")).toHaveText(["Changed since", "No longer in the folder", "Same as now"]);
  await expect(page.locator(".cm-outline-empty")).toHaveText("From Today 10:30. Enter puts a note back without overwriting.");
  expect(await of(page, "listBackupNotes")).toEqual([{ type: "listBackupNotes", name: "newest" }]);
});

test("Enter on a note asks native to put it back and says what native did", async ({ page }) => {
  await open(page);
  await run(page);
  await page.keyboard.press("Enter");
  await page.getByRole("combobox", { name: "Filter the backup's notes" }).fill("gone");
  await page.keyboard.press("Enter");
  await expect(noteList(page)).toHaveCount(0);
  await expect(page.locator(".toast")).toHaveText("Restored Gone.md.");
  expect(await of(page, "restoreFromBackup")).toEqual([{ type: "restoreFromBackup", name: "newest", path: "Gone.md" }]);
});

test("⌥↩ shows a backup in Finder, and a backup native cannot read says why and stays listed", async ({ page }) => {
  await open(page);
  await run(page);
  await page.keyboard.press("Alt+Enter");
  expect(await of(page, "showBackup")).toEqual([{ type: "showBackup", name: "newest" }]);
  await expect(backupList(page)).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toHaveText("Margin has no such backup.");
  await expect(backupList(page)).toHaveCount(1);
  await expect(noteList(page)).toHaveCount(0);
});

test("with no backups the list says so, and native's menu item opens the same list", async ({ page }) => {
  await open(page, []);
  await receive(page, { type: "runCommand", name: "editor.browseBackups" });
  await expect(backupList(page).getByRole("option")).toHaveCount(0);
  await expect(page.locator(".cm-outline-empty")).toHaveText("No backups yet");
});
