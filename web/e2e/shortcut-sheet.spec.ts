import { expect, test, type Page } from "@playwright/test";
import { checkEdits } from "./edit-cases";
import { openEditorPage, receive } from "./editor-page";

const native = [
  { keys: "⌘L", action: "Find Notes", place: "Panel" },
  { keys: "⌘/", action: "Keyboard Shortcuts", place: "Panel" },
  { keys: "↑ ↓", action: "Move the list selection", place: "Search field" },
];

const editorRows = [
  "↩Continue a list or quote, or end it on an empty item",
  "⌫Take off a list or quote mark at its start",
  "TabNest a list item, or type a tab",
  "⇧TabMove a list item out a level",
  "⌘BBold",
  "⌘IItalic",
  "⌘⇧XStrikethrough",
  "⌘⇧CInline code",
  "⌘⇧KFenced code block",
  "⌘KLink",
  "⌥⌘1Heading 1",
  "⌥⌘2Heading 2",
  "⌥⌘3Heading 3",
  "⌥⌘4Heading 4",
  "⌥⌘5Heading 5",
  "⌥⌘6Heading 6",
  "⌥⌘0Paragraph",
  "⌘⇧8Bullet list",
  "⌘⇧7Numbered list",
  "⌘⇧TTask item",
  "⌘⇧LToggle the task checkbox on the current line",
  "⌘FFind",
  "⌥⌘FFind and replace",
  "⌘GFind next",
  "⇧⌘GFind previous",
  "⌘EUse the selection for find",
  "⌘⇧OOutline",
  "EscClose the find bar or the outline",
  "⌘-clickOpen a link",
  "[[Link to a note",
];

async function openSheet(page: Page): Promise<void> {
  await openEditorPage(page);
  await page.evaluate(() =>
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") (window as unknown as { escapePrevented: boolean }).escapePrevented = event.defaultPrevented;
    }),
  );
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "line", profile: "all" });
  await page.locator(".cm-content").focus();
  await receive(page, { type: "showShortcuts", shortcuts: native });
}

const sheet = (page: Page) => page.getByRole("dialog", { name: "Keyboard Shortcuts" });

test("⌘/ shows every shortcut, native ones and every key the editor binds, grouped by where it works", async ({ page }) => {
  await openSheet(page);
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).locator("h3")).toHaveText(["Panel", "Search field", "Editor"]);
  await expect(sheet(page).locator("section").nth(0).locator(".sheet-row")).toHaveText(["⌘LFind Notes", "⌘/Keyboard Shortcuts"]);
  await expect(sheet(page).locator("section").nth(1).locator(".sheet-row")).toHaveText(["↑ ↓Move the list selection"]);
  await expect(sheet(page).locator("section").nth(2).locator(".sheet-row")).toHaveText(editorRows);
});

test("Esc, Done, a click outside, or ⌘/ again close the sheet, and Esc goes no further", async ({ page }) => {
  await openSheet(page);
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as { escapePrevented?: boolean }).escapePrevented)).toBe(true);
  await receive(page, { type: "showShortcuts", shortcuts: native });
  await sheet(page).getByRole("button", { name: "Done" }).click();
  await expect(sheet(page)).toBeHidden();
  await receive(page, { type: "showShortcuts", shortcuts: native });
  await page.mouse.click(4, 4);
  await expect(sheet(page)).toBeHidden();
  await receive(page, { type: "showShortcuts", shortcuts: native });
  await receive(page, { type: "showShortcuts", shortcuts: native });
  await expect(sheet(page)).toBeHidden();
  await expect(page.locator(".cm-content")).toBeFocused();
});

test("the sheet sits on a neutral surface with a neutral hairline", async ({ page }) => {
  await openSheet(page);
  const border = await sheet(page).evaluate((node) => getComputedStyle(node).borderTopColor);
  const [r, g, b] = border.match(/[\d.]+/g)?.map(Number) ?? [];
  expect([r, g]).toEqual([b, b]);
});

test("⌘/ in the editor leaves the text alone, so the menu can show the sheet", async ({ page }) => {
  await checkEdits(page, [["line|", ["Meta+Slash"], "line|"]]);
});
