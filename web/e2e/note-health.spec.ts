import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M16.3: Note Health lists the open note's links that lead nowhere, with their lines, and offers to
// create the note or remove the link.

const id = "Journal/Day.md";
const text = ["# Day", "See [[Ghost]] and [[Plan#Pricing]].", "A [gone](Gone%20Note.md) link.", "![b](attachments/gone.png) end"].join("\n");
const issues = [
  { kind: "missingNote", line: 1, target: "Ghost" },
  { kind: "missingHeading", line: 1, target: "Plan#Pricing" },
  { kind: "missingNote", line: 2, target: "Gone%20Note.md" },
  { kind: "missingFile", line: 3, target: "attachments/gone.png" },
];

async function open(page: Page): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id, epoch: 1, text, profile: "all" });
  await page.locator(".cm-content").focus();
}

const panel = (page: Page) => page.locator(".cm-note-health");
const rows = (page: Page) => panel(page).locator("li");
const noteText = async (page: Page) => ((await receive(page, { type: "flush" })) as { text: string }).text;

test("the panel lists each issue with its line and what is missing, and a click goes to the line", async ({ page }) => {
  await open(page);
  await receive(page, { type: "noteHealth", id, issues });
  await expect(rows(page).locator(".cm-note-health-go")).toHaveText([
    "Line 2GhostNote not found",
    "Line 2Plan#PricingHeading not found",
    "Line 3Gone%20Note.mdNote not found",
    "Line 4attachments/gone.pngFile not found",
  ]);
  await expect(rows(page).nth(0).locator(".cm-note-health-action")).toHaveText(["Create Note", "Remove Link"]);
  await expect(rows(page).nth(1).locator(".cm-note-health-action")).toHaveText(["Remove Link"]);
  // The caret goes to the start of the issue's line, where the next key lands.
  await rows(page).nth(3).locator(".cm-note-health-go").click();
  await page.keyboard.type("X");
  expect((await noteText(page)).split("\n")[3]).toBe("X![b](attachments/gone.png) end");
});

test("Remove Link leaves the link's text and drops the row, and Create Note asks native for the note", async ({ page }) => {
  await open(page);
  await receive(page, { type: "noteHealth", id, issues });
  await rows(page).nth(0).getByRole("button", { name: "Remove Link" }).click();
  await expect(rows(page)).toHaveCount(3);
  expect((await noteText(page)).split("\n")[1]).toBe("See Ghost and [[Plan#Pricing]].");
  await rows(page).nth(2).getByRole("button", { name: "Remove Link" }).click();
  expect((await noteText(page)).split("\n")[3]).toBe(" end");
  await rows(page).nth(1).getByRole("button", { name: "Create Note" }).click();
  const asked = (await sent(page)).filter((m) => (m as { type: string }).type === "openWikiLink");
  expect(asked).toEqual([{ type: "openWikiLink", target: "Gone Note", create: true }]);
});

test("a healthy note says so, and Esc or Done closes the panel", async ({ page }) => {
  await open(page);
  await receive(page, { type: "noteHealth", id, issues: [] });
  await expect(panel(page).locator(".cm-note-health-none")).toHaveText("No broken links or missing images.");
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await receive(page, { type: "noteHealth", id, issues });
  await panel(page).getByRole("button", { name: "Done" }).click();
  await expect(panel(page)).toHaveCount(0);
  await receive(page, { type: "noteHealth", id: "Other.md", issues });
  await expect(panel(page)).toHaveCount(0);
});
