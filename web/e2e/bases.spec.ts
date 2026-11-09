import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M28.5: a base block or a .base file draws a table view, in the editor and the preview, and a click opens the note.
const base = 'filters:\n  and:\n    - file.hasTag("work")\nformulas:\n  ppu: price / pages\nproperties:\n  status:\n    displayName: Status\nviews:\n  - type: table\n    name: Open work\n    order: [file.name, status, priority]\n';
const note = `# Work\n\n\`\`\`base\n${base}\`\`\`\n\nAfter the base.\n`;
const rows = {
  rows: [
    { id: "Projects/Plan.md", values: { "file.name": { text: "Plan" }, status: { text: "draft" }, priority: { number: 2 } } },
    { id: "Zeta.md", values: { "file.name": { text: "Zeta" }, status: { text: "done" } } },
  ],
  unreadable: [],
};

async function open(page: Page, text: string, reply: unknown = rows, id = "Work.md"): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await page.evaluate((answer) => {
    const held = window as unknown as { __baseAnswer: unknown; webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } };
    held.__baseAnswer = answer;
    const margin = held.webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      const recorded = previous(message);
      if (message.type !== "evaluateBase") return recorded;
      return held.__baseAnswer === "fail" ? Promise.reject(new Error("native did not answer")) : Promise.resolve(held.__baseAnswer);
    };
  }, reply);
  await receive(page, { type: "openDocument", id, epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
}

const view = (page: Page) => page.getByRole("region", { name: "Open work" }).first();
const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: { type: string }[] }).__sent.filter((message) => message.type === wanted), type);

test("a base block draws its first view as a table, and asks native for the columns it shows", async ({ page }) => {
  await open(page, note);
  await expect(view(page).getByRole("columnheader")).toHaveText(["Name", "Status", "priority"]);
  await expect(view(page).getByRole("row")).toHaveCount(3);
  await expect(view(page).getByRole("row").nth(1)).toHaveText(["Plan", "draft", "2"].join(""));
  await expect(view(page).getByRole("row").nth(2)).toHaveText(["Zeta", "done", ""].join(""));
  expect(await sent(page, "evaluateBase")).toEqual([{ type: "evaluateBase", filter: { and: [{ test: 'file.hasTag("work")' }] }, columns: ["file.name", "status", "priority"] }]);
});

test("formulas show as Not supported, and the base's text stays as it was", async ({ page }) => {
  await open(page, note);
  await expect(view(page)).toContainText("Not supported: formulas");
  expect(await receive(page, { type: "flush" })).toBeNull();
});

test("a click on a note's name opens it", async ({ page }) => {
  await open(page, note);
  await view(page).getByRole("button", { name: "Plan", exact: true }).click();
  expect(await sent(page, "openNote")).toEqual([{ type: "openNote", id: "Projects/Plan.md" }]);
});

test("the preview draws the same table", async ({ page }) => {
  await open(page, note);
  await receive(page, { type: "setMode", mode: "preview" });
  const drawn = page.locator(".preview").getByRole("region", { name: "Open work" });
  await expect(drawn.getByRole("row")).toHaveCount(3);
  await drawn.getByRole("button", { name: "Zeta", exact: true }).click();
  expect(await sent(page, "openNote")).toEqual([{ type: "openNote", id: "Zeta.md" }]);
});

test("a .base file is one base, drawn below its text", async ({ page }) => {
  await open(page, base, rows, "Work.base");
  await expect(view(page).getByRole("row")).toHaveCount(3);
});

test("a test native cannot read shows no notes and says which", async ({ page }) => {
  await open(page, note, { rows: [], unreadable: ["now() > 1"] });
  await expect(view(page)).toContainText("Margin cannot read now() > 1, so this base shows no notes.");
  await expect(view(page).getByRole("row")).toHaveCount(0);
});

// M28.F2: a base drawn before the index held the folder asks again when native says the notes changed.
test("a base asks again when native says the notes changed", async ({ page }) => {
  await open(page, note, { rows: [], unreadable: [] });
  await expect(view(page).locator(".base-note").last()).toHaveText("No notes match.");
  await page.evaluate((answer) => {
    (window as unknown as { __baseAnswer: unknown }).__baseAnswer = answer;
  }, rows);
  expect(await receive(page, { type: "notesChanged" })).toBeNull();
  await expect(view(page).getByRole("row")).toHaveCount(3);
  expect(await sent(page, "evaluateBase")).toHaveLength(2);
});

// M28.F4: a failed evaluation is not an empty folder.
test("an evaluation that fails says Margin could not read the notes, not that none match", async ({ page }) => {
  await open(page, note, "fail");
  await expect(view(page).locator(".base-note").last()).toHaveText("Margin could not read the notes for this base.");
  await expect(view(page).getByRole("row")).toHaveCount(0);
});

test("YAML that does not parse says so, and asks native nothing", async ({ page }) => {
  await open(page, "```base\nfilters: [unclosed\n```\n");
  await expect(page.locator(".base-view").first()).toContainText("This base does not parse");
  expect(await sent(page, "evaluateBase")).toEqual([]);
});

// M28.8: native asks the page for a saved search's filter, and the answer has the reply fixture's shape.
test("native reads a saved search's filter through the page", async ({ page }) => {
  await openEditorPage(page);
  expect(await receive(page, { type: "readBaseFilter", text: 'filters:\n  and:\n    - file.hasTag("work")\n' })).toEqual({ filter: { and: [{ test: 'file.hasTag("work")' }] } });
  expect(await receive(page, { type: "readBaseFilter", text: "filters: [unclosed\n" })).toEqual({ problem: "This base does not parse: deficient indentation (2:1)" });
});
