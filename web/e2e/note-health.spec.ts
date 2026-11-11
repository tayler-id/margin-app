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

// M16.F3: the rows keep to their links while the note is edited under the open panel.
const twins = ["# Day", "[[Ghost]] first", "[[Ghost]] second", "Both [[Ghost]] and [[Ghost|again]]."].join("\n");
const twinIssues = [
  { kind: "missingNote", line: 1, target: "Ghost" },
  { kind: "missingNote", line: 2, target: "Ghost" },
  { kind: "missingNote", line: 3, target: "Ghost" },
  { kind: "missingNote", line: 3, target: "Ghost" },
];
const lineLabels = (page: Page) => rows(page).locator(".cm-note-health-line");

async function openTwins(page: Page): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id, epoch: 1, text: twins, profile: "all" });
  await page.locator(".cm-content").focus();
  await receive(page, { type: "noteHealth", id, issues: twinIssues });
  await expect(lineLabels(page)).toHaveText(["Line 2", "Line 3", "Line 4", "Line 4"]);
}

test("a line typed above moves each row with its link, and Remove Link takes that row's own link", async ({ page }) => {
  await openTwins(page);
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.type("Top");
  await page.keyboard.press("Enter");
  expect((await noteText(page)).split("\n").slice(0, 2)).toEqual(["Top", "# Day"]);
  await expect(lineLabels(page)).toHaveText(["Line 3", "Line 4", "Line 5", "Line 5"]);
  await rows(page).nth(1).getByRole("button", { name: "Remove Link" }).click();
  await expect(rows(page)).toHaveCount(3);
  expect((await noteText(page)).split("\n").slice(2, 4)).toEqual(["[[Ghost]] first", "Ghost second"]);
  // The last row is the second link to Ghost on its line.
  await rows(page).nth(2).getByRole("button", { name: "Remove Link" }).click();
  expect((await noteText(page)).split("\n")[4]).toBe("Both [[Ghost]] and again.");
  await expect(lineLabels(page)).toHaveText(["Line 3", "Line 5"]);
  await rows(page).nth(0).locator(".cm-note-health-go").click();
  await page.keyboard.type("X");
  expect((await noteText(page)).split("\n")[2]).toBe("X[[Ghost]] first");
});

test("a row stays through typing beside its link and goes when the link is deleted", async ({ page }) => {
  await openTwins(page);
  await rows(page).nth(0).locator(".cm-note-health-go").click();
  await page.keyboard.type("See ");
  await expect(rows(page)).toHaveCount(4);
  await rows(page).nth(1).locator(".cm-note-health-go").click();
  await page.keyboard.press("Meta+Shift+ArrowRight");
  await page.keyboard.press("Backspace");
  expect((await noteText(page)).split("\n").slice(1, 3)).toEqual(["See [[Ghost]] first", ""]);
  await expect(lineLabels(page)).toHaveText(["Line 2", "Line 4", "Line 4"]);
  await rows(page).nth(0).getByRole("button", { name: "Remove Link" }).click();
  expect((await noteText(page)).split("\n")[1]).toBe("See Ghost first");
  await expect(lineLabels(page)).toHaveText(["Line 4", "Line 4"]);
});

test("Create Note takes a target whose percent escape is not one", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id, epoch: 1, text: "A [sale](100%.md) link.", profile: "all" });
  await receive(page, { type: "noteHealth", id, issues: [{ kind: "missingNote", line: 0, target: "100%.md" }] });
  await rows(page).nth(0).getByRole("button", { name: "Create Note" }).click();
  const asked = (await sent(page)).filter((m) => (m as { type: string }).type === "openWikiLink");
  expect(asked).toEqual([{ type: "openWikiLink", target: "100%", create: true }]);
});

test("a later report replaces the rows in the open panel", async ({ page }) => {
  await open(page);
  await receive(page, { type: "noteHealth", id, issues: [] });
  await expect(panel(page).locator(".cm-note-health-none")).toHaveCount(1);
  await receive(page, { type: "noteHealth", id, issues });
  await expect(panel(page).locator(".cm-note-health-none")).toHaveCount(0);
  await expect(rows(page).locator(".cm-note-health-target")).toHaveText(["Ghost", "Plan#Pricing", "Gone%20Note.md", "attachments/gone.png"]);
  // As many issues as before, each another link.
  await receive(page, { type: "noteHealth", id, issues: [...issues].reverse() });
  await expect(rows(page).locator(".cm-note-health-target")).toHaveText(["attachments/gone.png", "Gone%20Note.md", "Plan#Pricing", "Ghost"]);
  await expect(lineLabels(page)).toHaveText(["Line 4", "Line 3", "Line 2", "Line 2"]);
  await receive(page, { type: "noteHealth", id, issues: [] });
  await expect(rows(page)).toHaveCount(0);
  await expect(panel(page).locator("ul")).toHaveCount(0);
  await expect(panel(page).locator(".cm-note-health-none")).toHaveText("No broken links or missing images.");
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
