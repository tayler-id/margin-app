import { expect, test } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// The cheat sheets in the built page: the palette's command opens each over the panel with its
// rows, the filter narrows them, and Esc closes it and gives the keys back to the note.

test("the schema sheet lists the abbreviations, and the filter keeps the ones with a primary key", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Sheet.md", epoch: 1, text: "Words\n", profile: "all", selection: { anchor: 0, head: 0 } });
  await receive(page, { type: "runCommand", name: "editor.cheatSheetSchema" });
  const sheet = page.getByRole("dialog", { name: "Schema Abbreviations Cheat Sheet" });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".cheat-said").first()).toHaveText("table:users>id:uuid+email:text");
  await sheet.getByRole("searchbox", { name: "Filter" }).fill("primary key");
  await expect(sheet.locator(".cheat-said")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(page.locator(".cm-content")).toBeFocused();
});

test("the math sheet lists lines by topic with their answers", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Sheet.md", epoch: 1, text: "Words\n", profile: "all", selection: { anchor: 0, head: 0 } });
  await receive(page, { type: "runCommand", name: "editor.cheatSheetMath" });
  const sheet = page.getByRole("dialog", { name: "Math Cheat Sheet" });
  await sheet.getByRole("searchbox", { name: "Filter" }).fill("10% of 200");
  const row = sheet.locator(".cheat-row").first();
  await expect(row.locator(".cheat-said")).toHaveText("10% of 200");
  await expect(row.locator(".cheat-gives")).toHaveText("20");
});

test("the HTML and CSS sheet lists Emmet examples by language, and the filter finds display: flex", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Sheet.md", epoch: 1, text: "Words\n", profile: "all", selection: { anchor: 0, head: 0 } });
  await receive(page, { type: "runCommand", name: "editor.cheatSheetEmmet" });
  const sheet = page.getByRole("dialog", { name: "HTML and CSS Abbreviations Cheat Sheet" });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator("h3")).toHaveText(["HTML", "JSX and TSX", "CSS"]);
  await expect(sheet.locator(".cheat-said").first()).toHaveText("ul>li*3");
  await sheet.getByRole("searchbox", { name: "Filter" }).fill("flex");
  const row = sheet.locator(".cheat-row");
  await expect(row).toHaveCount(1);
  await expect(row.locator(".cheat-said")).toHaveText("df");
  await expect(row.locator(".cheat-gives")).toHaveText("display: flex;");
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(page.locator(".cm-content")).toBeFocused();
});

test("the Markdown sheet opens from the palette, lists what to type with each command's key, and filters", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Sheet.md", epoch: 1, text: "Words\n", profile: "all", selection: { anchor: 0, head: 0 } });
  await receive(page, { type: "runCommand", name: "editor.cheatSheetMarkdown" });
  const sheet = page.getByRole("dialog", { name: "Markdown Cheat Sheet" });
  await sheet.getByRole("searchbox", { name: "Filter" }).fill("heading 1");
  const row = sheet.locator(".cheat-row").first();
  await expect(row.locator(".cheat-said")).toHaveText("# Title");
  await expect(row.locator(".cheat-gives")).toHaveText("Heading 1, also ⌥⌘1");
});

test("the Slash Menu sheet opens from the palette and shows what a row puts in", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Sheet.md", epoch: 1, text: "Words\n", profile: "all", selection: { anchor: 0, head: 0 } });
  await receive(page, { type: "runCommand", name: "editor.cheatSheetSlash" });
  const sheet = page.getByRole("dialog", { name: "Slash Menu Cheat Sheet" });
  await sheet.getByRole("searchbox", { name: "Filter" }).fill("calc");
  const row = sheet.locator(".cheat-row").first();
  await expect(row.locator(".cheat-said")).toHaveText("/calc block");
  await expect(row.locator(".cheat-gives")).toHaveText("```calc\n…\n```");
});

test("the Bases sheet opens from the palette and says what a filter test does", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Sheet.md", epoch: 1, text: "Words\n", profile: "all", selection: { anchor: 0, head: 0 } });
  await receive(page, { type: "runCommand", name: "editor.cheatSheetBases" });
  const sheet = page.getByRole("dialog", { name: "Bases Cheat Sheet" });
  await sheet.getByRole("searchbox", { name: "Filter" }).fill("inFolder");
  const row = sheet.locator(".cheat-row").first();
  await expect(row.locator(".cheat-said")).toHaveText('file.inFolder("Projects")');
  await expect(row.locator("span.cheat-gives")).toHaveText("A note sits in that folder or one inside it.");
});

test("the Search Filters sheet opens from the palette and says what a filter finds", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Sheet.md", epoch: 1, text: "Words\n", profile: "all", selection: { anchor: 0, head: 0 } });
  await receive(page, { type: "runCommand", name: "editor.cheatSheetSearch" });
  const sheet = page.getByRole("dialog", { name: "Search Filters Cheat Sheet" });
  await sheet.getByRole("searchbox", { name: "Filter" }).fill("7d");
  const row = sheet.locator(".cheat-row").first();
  await expect(row.locator(".cheat-said")).toHaveText("modified:7d");
  await expect(row.locator("span.cheat-gives")).toHaveText("Changed in the last 7 days, today included");
});
