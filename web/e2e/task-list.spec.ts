import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.24: Open Tasks lists every open task across notes under its note's name, and Enter opens
// the note at the task's line. The page asks native with listTasks, which this spec answers.

const tasks = {
  notes: [
    { id: "Work/Week.md", title: "Week", folder: "Work", tasks: [{ line: 2, text: "Send the café notes" }, { line: 5, text: "Book the hall", heading: "Friday" }] },
    { id: "Plan.md", title: "Plan", folder: "", tasks: [{ line: 5, text: "Call the pier office", heading: "This week" }] },
  ],
  more: 0,
};

async function open(page: Page, reply: unknown = tasks): Promise<void> {
  await openEditorPage(page);
  await page.evaluate((answer) => {
    Object.assign(window, { __tasks: answer });
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "listTasks") return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      return Promise.resolve((window as unknown as { __tasks: unknown }).__tasks);
    };
  }, reply);
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text: "# Draft\n\nWriting here.\n", profile: "all" });
  await page.locator(".cm-content").focus();
  await showTasks(page);
}

async function showTasks(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Open Tasks");
  await page.keyboard.press("Enter");
}

const list = (page: Page) => page.getByRole("listbox", { name: "Open tasks" });
const filter = (page: Page) => page.getByRole("combobox", { name: "Filter open tasks" });
const opened = async (page: Page) => (await sent(page)).filter((m) => (m as { type: string }).type === "openTask");

test("each open task stands under its note's folder and name, with its heading, and a line counts them", async ({ page }) => {
  await open(page);
  await expect(filter(page)).toBeFocused();
  const rows = list(page).getByRole("option");
  await expect(rows).toHaveCount(3);
  await expect(list(page).locator(".cm-list-kicker")).toHaveText(["Work/Week", "Plan"]);
  await expect(rows.nth(0)).toContainText("Send the café notes");
  await expect(rows.nth(0).locator(".cm-list-detail")).toHaveCount(0);
  await expect(rows.nth(1).locator(".cm-list-detail")).toHaveText("Friday");
  await expect(rows.nth(2).locator(".cm-list-detail")).toHaveText("This week");
  await expect(page.locator(".cm-outline-empty")).toHaveText("3 open tasks in 2 notes");
  expect((await sent(page)).filter((m) => (m as { type: string }).type === "listTasks")).toEqual([{ type: "listTasks" }]);
});

test("the filter reads the task's words, and Enter opens the note at the task's line", async ({ page }) => {
  await open(page);
  await filter(page).fill("week");
  await expect(page.locator(".cm-outline-empty")).toHaveText("No matching tasks");
  await filter(page).fill("hall");
  await expect(list(page).getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(list(page)).toHaveCount(0);
  expect(await opened(page)).toEqual([{ type: "openTask", id: "Work/Week.md", line: 5, text: "Book the hall" }]);
});

test("Esc closes the list and opens nothing, and a click opens the task it names", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  expect(await opened(page)).toEqual([]);
  await showTasks(page);
  await list(page).getByRole("option").nth(2).click();
  await expect(list(page)).toHaveCount(0);
  expect(await opened(page)).toEqual([{ type: "openTask", id: "Plan.md", line: 5, text: "Call the pier office" }]);
});

test("when native stopped at its limit the count names the older notes it did not read", async ({ page }) => {
  await open(page, { ...tasks, more: 4788 });
  await expect(list(page).getByRole("option")).toHaveCount(3);
  await expect(page.locator(".cm-outline-empty")).toHaveText("3 open tasks in 2 notes, and more in 4,788 older notes");
});

test("Open Tasks again while the list is open shows native's new reply", async ({ page }) => {
  await open(page);
  await expect(list(page).getByRole("option")).toHaveCount(3);
  await page.evaluate(() => Object.assign(window, { __tasks: { notes: [{ id: "Plan.md", title: "Plan", folder: "", tasks: [{ line: 9, text: "Paint the rails" }] }], more: 0 } }));
  await showTasks(page);
  await expect(list(page).getByRole("option")).toHaveCount(1);
  await expect(list(page).getByRole("option")).toContainText("Paint the rails");
});

test("with no open tasks the list says so", async ({ page }) => {
  await open(page, { notes: [], more: 0 });
  await expect(list(page).getByRole("option")).toHaveCount(0);
  await expect(page.locator(".cm-outline-empty")).toHaveText("No open tasks");
});
