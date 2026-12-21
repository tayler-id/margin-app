import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "Commands": user bindings reach the keymap, the sheet and the palette at once.
const cmdJ = { key: "j", mods: ["cmd"] };

async function open(page: Page, text = "word\n"): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+a");
}

const firstLine = (page: Page) => page.locator(".cm-line").first();

test("a rebind moves the command to the new key and frees the old one", async ({ page }) => {
  await open(page);
  await receive(page, { type: "bindings", bindings: { "editor.bold": [cmdJ] } });
  await page.keyboard.press("Meta+b");
  await expect(firstLine(page)).toHaveText("word");
  await page.keyboard.press("Meta+j");
  await expect(firstLine(page)).toHaveText("**word**");
});

test("an unbind leaves the command with no key", async ({ page }) => {
  await open(page);
  await receive(page, { type: "bindings", bindings: { "editor.bold": null } });
  await page.keyboard.press("Meta+b");
  await expect(firstLine(page)).toHaveText("word");
});

test("empty bindings bring the defaults back", async ({ page }) => {
  await open(page);
  await receive(page, { type: "bindings", bindings: { "editor.bold": [cmdJ] } });
  await receive(page, { type: "bindings", bindings: {} });
  await page.keyboard.press("Meta+b");
  await expect(firstLine(page)).toHaveText("**word**");
});

test("a rebind holds in a note opened afterwards and in one opened before it", async ({ page }) => {
  await open(page);
  await receive(page, { type: "openDocument", id: "B.md", epoch: 2, text: "other\n", profile: "all" });
  await receive(page, { type: "bindings", bindings: { "editor.bold": [cmdJ] } });
  await receive(page, { type: "openDocument", id: "A.md", epoch: 3, text: "word\n", profile: "all" });
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+a");
  await page.keyboard.press("Meta+b");
  await expect(firstLine(page)).toHaveText("word");
  await page.keyboard.press("Meta+j");
  await expect(firstLine(page)).toHaveText("**word**");
});

test("the reply names both commands in a conflict and each command's real keys", async ({ page }) => {
  await open(page);
  const reply = (await receive(page, { type: "bindings", bindings: { "editor.italic": [{ key: "b", mods: ["cmd"] }] } })) as {
    commands: { id: string; keys: unknown[] }[];
    conflicts: { ids: string[] }[];
  };
  expect(reply.conflicts.map(({ ids }) => ids)).toEqual([["editor.bold", "editor.italic"]]);
  expect(reply.commands.find(({ id }) => id === "editor.italic")?.keys).toEqual([{ key: "b", mods: ["cmd"] }]);
  expect(reply.commands.find(({ id }) => id === "editor.bold")?.keys).toEqual([]);
});

test("a panel command taking an editor key frees the editor's keymap of it", async ({ page }) => {
  await open(page);
  await receive(page, { type: "commands", list: [{ id: "native.newNote", title: "New Note", place: "panel", group: "Note", defaultKeys: [{ key: "b", mods: ["cmd"] }] }] });
  await page.keyboard.press("Meta+b");
  await expect(firstLine(page)).toHaveText("word");
});

// M13-P1-1: CodeMirror's default keymap sits under the table's, so a chord the table freed fell through to it.
test("a freed key does nothing, though CodeMirror's defaults bind it to delete the line", async ({ page }) => {
  await open(page, "keep this line\nand this one\n");
  await page.keyboard.press("ArrowDown");
  await receive(page, { type: "bindings", bindings: { "editor.fence": null } });
  await page.keyboard.press("Meta+Shift+k");
  await expect(page.locator(".cm-line")).toHaveText(["keep this line", "and this one", ""]);
});

test("a key moved to another command's chord frees the old chord too", async ({ page }) => {
  await open(page, "keep this line\n");
  await receive(page, { type: "bindings", bindings: { "editor.fence": [cmdJ] } });
  await page.keyboard.press("Meta+Shift+k");
  await expect(firstLine(page)).toHaveText("keep this line");
});

test("an unbound Select All or Undo leaves those keys doing nothing in the note", async ({ page }) => {
  await open(page, "word\n");
  const selectAll = { id: "native.selectAll", title: "Select All", place: "panel", group: "Edit", defaultKeys: [{ key: "a", mods: ["cmd"] }] };
  const undo = { id: "native.undo", title: "Undo", place: "panel", group: "Edit", defaultKeys: [{ key: "z", mods: ["cmd"] }] };
  await receive(page, { type: "commands", list: [selectAll, undo] });
  await receive(page, { type: "bindings", bindings: { "native.selectAll": null, "native.undo": null } });
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type("x");
  await page.keyboard.press("Meta+z");
  await expect(firstLine(page)).toHaveText("xword");
  await page.keyboard.press("Meta+a");
  expect(await page.evaluate(() => String(window.getSelection()))).toBe("");
});

test("a key still bound in the menu is left to the menu, so its default keeps working", async ({ page }) => {
  await open(page, "word\n");
  await receive(page, { type: "commands", list: [{ id: "native.undo", title: "Undo", place: "panel", group: "Edit", defaultKeys: [{ key: "z", mods: ["cmd"] }] }] });
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.type("x");
  await expect(firstLine(page)).toHaveText("xword");
  await page.waitForTimeout(600);
  await page.keyboard.press("Meta+z");
  await expect(firstLine(page)).toHaveText("word");
});

test("a text system key is never blocked, so ⌘⌫ still deletes to the start of the line in the note", async ({ page }) => {
  await open(page, "word\n");
  await receive(page, { type: "commands", list: [{ id: "native.trashNote", title: "Move to Trash", place: "panel", group: "Note", defaultKeys: [{ key: "Backspace", mods: ["cmd"] }] }] });
  await receive(page, { type: "bindings", bindings: { "native.trashNote": null } });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Meta+ArrowRight");
  await page.keyboard.press("Meta+Backspace");
  await expect(firstLine(page)).toHaveText("");
});

test("the palette closes when native says so, and says nothing back", async ({ page }) => {
  await open(page);
  await receive(page, { type: "showPalette" });
  await expect(page.getByRole("dialog", { name: "Commands" })).toBeVisible();
  await receive(page, { type: "closePalette" });
  await expect(page.getByRole("dialog", { name: "Commands" })).toBeHidden();
  await receive(page, { type: "closePalette" });
  const closes = await page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent.filter(({ type }) => type === "paletteClosed"));
  expect(closes).toEqual([]);
});

test("the sheet shows a rebind", async ({ page }) => {
  await open(page);
  await receive(page, { type: "bindings", bindings: { "editor.bold": [cmdJ] } });
  await receive(page, { type: "showShortcuts" });
  await expect(page.locator(".sheet-row", { hasText: "Bold" }).first()).toHaveText("Bold⌘J");
});
