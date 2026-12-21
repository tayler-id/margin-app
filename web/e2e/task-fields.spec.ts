import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.50: Open Tasks reads each task's due date, priority and owner, shows them under its words, and filters by them.

const tasks = {
  notes: [
    {
      id: "Harbour.md",
      title: "Harbour",
      folder: "",
      tasks: [
        { line: 3, text: "Send the budget 📅 2026-11-10 ⏫ [owner:: Ada]", heading: "Money" },
        { line: 4, text: "Book the room [due:: 2026-11-20] [owner:: Bo]" },
        { line: 5, text: "Order buoys" },
      ],
    },
  ],
  more: 0,
};

async function open(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date("2026-11-14T10:00:00"));
  await openEditorPage(page);
  await page.evaluate((answer) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "listTasks") return previous(message);
      return Promise.resolve(answer);
    };
  }, tasks);
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text: "# Draft\n", profile: "all" });
  await page.locator(".cm-content").focus();
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Open Tasks");
  await page.keyboard.press("Enter");
}

const list = (page: Page) => page.getByRole("listbox", { name: "Open tasks" });
const filter = (page: Page) => page.getByRole("combobox", { name: "Filter open tasks" });
/** A row's line of words, which sits between its kicker and its detail. */
const words = (row: ReturnType<Page["locator"]>) => row.locator(":scope > :not(.cm-list-kicker):not(.cm-list-detail)").first();

test("each row shows the task's words, and below them its heading, due date, priority and owner", async ({ page }) => {
  await open(page);
  const rows = list(page).getByRole("option");
  await expect(rows).toHaveCount(3);
  await expect(words(rows.nth(0))).toHaveText("Send the budget");
  await expect(rows.nth(0).locator(".cm-list-detail")).toHaveText("Money · due 2026-11-10 · high priority · Ada");
  await expect(words(rows.nth(1))).toHaveText("Book the room");
  await expect(rows.nth(1).locator(".cm-list-detail")).toHaveText("due 2026-11-20 · Bo");
  await expect(rows.nth(2).locator(".cm-list-detail")).toHaveCount(0);
});

test("overdue keeps the tasks due before today, and owner: keeps an owner's", async ({ page }) => {
  await open(page);
  await filter(page).fill("overdue");
  await expect(list(page).getByRole("option")).toHaveCount(1);
  await expect(list(page).getByRole("option").first()).toContainText("Send the budget");
  await filter(page).fill("owner:bo");
  await expect(list(page).getByRole("option")).toHaveCount(1);
  await expect(list(page).getByRole("option").first()).toContainText("Book the room");
  await filter(page).fill("buoys");
  await expect(list(page).getByRole("option")).toHaveCount(1);
});

test("Enter opens the task by its whole line, fields and all, as native finds it", async ({ page }) => {
  await open(page);
  await filter(page).fill("owner:ada");
  await page.keyboard.press("Enter");
  const opened = (await sent(page)).filter((m) => (m as { type: string }).type === "openTask");
  expect(opened).toEqual([{ type: "openTask", id: "Harbour.md", line: 3, text: "Send the budget 📅 2026-11-10 ⏫ [owner:: Ada]" }]);
});
