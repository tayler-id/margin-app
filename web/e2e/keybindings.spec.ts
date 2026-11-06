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

test("the sheet shows a rebind", async ({ page }) => {
  await open(page);
  await receive(page, { type: "bindings", bindings: { "editor.bold": [cmdJ] } });
  await receive(page, { type: "showShortcuts" });
  await expect(page.locator(".sheet-row", { hasText: "Bold" }).first()).toHaveText("Bold⌘J");
});
