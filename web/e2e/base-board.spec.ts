import { expect, test, type Locator, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M28.7: a board view puts cards in columns by a property, and moving a card sets that property.
const board = "views:\n  - type: board\n    name: Pipeline\n    groupBy: status\n    order: [file.name, priority]\n";
const note = `---\nstatus: doing\n---\n# Board\n\n\`\`\`base\n${board}\`\`\`\n`;
const plan = "---\nstatus: draft\npriority: 2\n---\nPlan body\n";
const zeta = "---\nstatus: done\n---\nZeta body\n";
const rows = {
  rows: [
    { id: "Alpha.md", values: { "file.name": { text: "Alpha" }, status: { text: "draft" }, priority: { number: 1.5 } } },
    { id: "Blank.md", values: { "file.name": { text: "Blank" }, status: { text: "" } } },
    { id: "Board.md", values: { "file.name": { text: "Board" }, status: { text: "doing" } } },
    { id: "Loose.md", values: { "file.name": { text: "Loose" } } },
    { id: "Projects/Plan.md", values: { "file.name": { text: "Plan" }, status: { text: "draft" }, priority: { number: 1.25 } } },
    { id: "Zeta.md", values: { "file.name": { text: "Zeta" }, status: { text: "done" } } },
  ],
  unreadable: [],
};

async function open(page: Page, text = note, reply: unknown = rows): Promise<void> {
  await page.setViewportSize({ width: 900, height: 700 });
  await openEditorPage(page);
  await page.evaluate(
    ({ answer, notes }: { answer: unknown; notes: Record<string, string> }) => {
      const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; id?: string }): unknown } } } }).webkit.messageHandlers.margin;
      const previous = margin.postMessage;
      margin.postMessage = (message) => {
        const recorded = previous(message);
        if (message.type === "evaluateBase") return Promise.resolve(answer);
        if (message.type === "readNote") return Promise.resolve({ text: notes[message.id ?? ""], digest: `digest of ${message.id ?? ""}` });
        if (message.type === "writeNote") return Promise.resolve({ edit: 3 });
        return recorded;
      };
    },
    { answer: reply, notes: { "Projects/Plan.md": plan, "Zeta.md": zeta } },
  );
  await receive(page, { type: "openDocument", id: "Board.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
}

const view = (page: Page, name = "Pipeline") => page.getByRole("region", { name }).first();
const column = (page: Page, name: string) => view(page).getByRole("group", { name, exact: true });
const card = (page: Page, name: string) => view(page).getByRole("listitem", { name, exact: true });
const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: { type: string }[] }).__sent.filter((message) => message.type === wanted), type);
const flushed = async (page: Page): Promise<string | null> => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;
const names = (list: Locator) => list.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));

async function box(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const found = await locator.boundingBox();
  if (!found) throw new Error("the element has no box on screen");
  return found;
}

/** A card's name, where a drag starts, so a drag that comes back to it would click it. */
const grip = (page: Page, name: string) => card(page, name).getByRole("button", { name, exact: true });

/** Drags with the mouse from a card's name onto a column's heading, pressing Escape before letting go when asked. */
async function drag(page: Page, name: string, to: Locator, escape = false): Promise<void> {
  const start = await box(grip(page, name));
  const end = await box(to);
  await page.mouse.move(start.x + 8, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + 20, start.y + start.height / 2 + 6, { steps: 3 });
  await page.mouse.move(end.x + end.width / 2, end.y + 12, { steps: 8 });
  if (escape) await page.keyboard.press("Escape");
  await page.mouse.up();
}

test("a board puts each note in the column of its value, sorted, and notes without one last", async ({ page }) => {
  await open(page);
  expect(await names(view(page).getByRole("group"))).toEqual(["doing", "done", "draft", "No status"]);
  expect(await names(column(page, "draft").getByRole("listitem"))).toEqual(["Alpha", "Plan"]);
  expect(await names(column(page, "No status").getByRole("listitem")), "an empty value counts as none").toEqual(["Blank", "Loose"]);
  await expect(card(page, "Alpha")).toContainText("priority1.5");
  expect(await sent(page, "evaluateBase")).toEqual([{ type: "evaluateBase", filter: null, columns: ["file.name", "priority", "status"] }]);
});

test("dragging a card onto another column sets that property in the card's note", async ({ page }) => {
  await open(page);
  const start = await box(grip(page, "Plan"));
  await page.mouse.move(start.x + 8, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y + start.height / 2, { steps: 4 });
  await page.mouse.move(start.x + 8, start.y + start.height / 2, { steps: 4 });
  await page.mouse.up();
  expect(await sent(page, "openNote"), "a drag back to the start does not open the note").toEqual([]);
  await drag(page, "Plan", column(page, "done"));
  await expect.poll(() => sent(page, "writeNote")).toEqual([{ type: "writeNote", id: "Projects/Plan.md", digest: "digest of Projects/Plan.md", text: plan.replace("status: draft", "status: done") }]);
  expect(await sent(page, "openNote"), "a drag that starts on the name does not open the note").toEqual([]);
});

test("a card's menu moves it to any other column", async ({ page }) => {
  await open(page);
  await card(page, "Plan").getByRole("button", { name: "Move Plan" }).click();
  const menu = view(page).getByRole("menu");
  expect(await menu.getByRole("menuitem").allTextContents()).toEqual(["doing", "done"]);
  await menu.getByRole("menuitem", { name: "done" }).click();
  await expect.poll(() => sent(page, "writeNote")).toEqual([{ type: "writeNote", id: "Projects/Plan.md", digest: "digest of Projects/Plan.md", text: plan.replace("status: draft", "status: done") }]);
  await expect(menu).toHaveCount(0);
});

test("Escape closes a card's menu and moves nothing", async ({ page }) => {
  await open(page);
  await card(page, "Plan").getByRole("button", { name: "Move Plan" }).click();
  await page.keyboard.press("Escape");
  await expect(view(page).getByRole("menu")).toHaveCount(0);
  await expect(card(page, "Plan").getByRole("button", { name: "Move Plan" })).toBeFocused();
  expect(await sent(page, "readNote")).toEqual([]);
});

test("the open note's card moves through the editor, and ⌘Z puts it back", async ({ page }) => {
  await open(page);
  await card(page, "Board").getByRole("button", { name: "Move Board" }).click();
  await view(page).getByRole("menu").getByRole("menuitem", { name: "done" }).click();
  expect(await flushed(page)).toBe(note.replace("status: doing", "status: done"));
  await expect.poll(() => names(column(page, "done").getByRole("listitem")), { message: "the card moved with the editor's text" }).toEqual(["Board", "Zeta"]);
  await expect(card(page, "Board").getByRole("button", { name: "Move Board" }), "focus follows the card").toBeFocused();
  await page.keyboard.press("Meta+z");
  expect(await flushed(page)).toBe(note);
  expect(await sent(page, "writeNote")).toEqual([]);
});

test("a number column sorts by value and sets a number, and a card leaves out the value its column shows", async ({ page }) => {
  await open(page, `# Board\n\n\`\`\`base\n${board.replace("groupBy: status", "groupBy: priority")}\`\`\`\n`);
  expect(await names(view(page).getByRole("group"))).toEqual(["1.25", "1.5", "No priority"]);
  await expect(card(page, "Plan")).not.toContainText("priority");
  await card(page, "Zeta").getByRole("button", { name: "Move Zeta" }).click();
  await view(page).getByRole("menu").getByRole("menuitem", { name: "1.25" }).click();
  await expect.poll(async () => ((await sent(page, "writeNote")) as unknown as { text: string }[]).map((write) => write.text)).toEqual([zeta.replace("status: done\n", "status: done\npriority: 1.25\n")]);
});

test("Escape during a drag moves nothing, and the No column takes no drop", async ({ page }) => {
  await open(page);
  await drag(page, "Plan", column(page, "done"), true);
  const start = await box(grip(page, "Plan"));
  const none = await box(column(page, "No status"));
  const done = await box(column(page, "done"));
  await page.mouse.move(start.x + 8, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(done.x + done.width / 2, done.y + 12, { steps: 6 });
  await expect(column(page, "done"), "a column that takes the card shows it").toHaveClass(/base-drop/);
  await page.mouse.move(none.x + none.width / 2, none.y + 12, { steps: 6 });
  await expect(view(page).locator(".base-drop")).toHaveCount(0);
  await page.mouse.up();
  expect(await sent(page, "readNote")).toEqual([]);
});

test("a card drops only on its own board", async ({ page }) => {
  const other = board.replace("name: Pipeline", "name: Other");
  await open(page, `${note}\n\`\`\`base\n${other}\`\`\`\n`);
  // Tall enough that both boards are on screen, where a pointer can reach them.
  await page.setViewportSize({ width: 900, height: 1800 });
  const target = page.getByRole("region", { name: "Other" }).getByRole("group", { name: "done", exact: true });
  await expect(target).toBeInViewport();
  const start = await box(grip(page, "Plan"));
  const end = await box(target);
  await page.mouse.move(start.x + 8, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + 12, { steps: 8 });
  await expect(page.locator(".base-drop"), "the other board's column does not offer to take the card").toHaveCount(0);
  await page.mouse.up();
  expect(await sent(page, "readNote")).toEqual([]);
});

test("a click on a card's name still opens the note", async ({ page }) => {
  await open(page);
  await card(page, "Zeta").getByRole("button", { name: "Zeta", exact: true }).click();
  expect(await sent(page, "openNote")).toEqual([{ type: "openNote", id: "Zeta.md" }]);
});

test("a board without groupBy says it needs one and asks native nothing", async ({ page }) => {
  await open(page, `# Board\n\n\`\`\`base\n${board.replace("    groupBy: status\n", "")}\`\`\`\n`);
  await expect(view(page)).toContainText("This board needs groupBy to sort its cards into columns.");
  expect(await sent(page, "evaluateBase")).toEqual([]);
});
