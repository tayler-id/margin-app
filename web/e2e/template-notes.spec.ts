import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M18.4: New Note from Template. The palette lists the templates, native asks for the title and
// makes the note, and the page then puts the template into it.

const native = [{ id: "native.newNote", title: "New Note", place: "panel", group: "Note", defaultKeys: [{ key: "n", mods: ["cmd"] }] }];

async function open(page: Page, id = "Roadmap.md", text = ""): Promise<void> {
  await page.setViewportSize({ width: 640, height: 500 });
  await page.clock.setFixedTime(new Date(2026, 10, 12, 9, 5));
  await openEditorPage(page);
  await receive(page, { type: "commands", list: native });
  await receive(page, { type: "openDocument", id, epoch: 1, text, profile: "all" });
  await page.locator(".cm-content").focus();
}

const palette = (page: Page) => page.getByRole("dialog", { name: "Commands" });
const field = (page: Page) => page.getByRole("combobox", { name: "Command" });
const rows = (page: Page) => palette(page).locator(".palette-title");
const posted = async (page: Page, type: string) => (await sent(page)).filter((message) => (message as { type: string }).type === type);
const noteText = async (page: Page) => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;

const builtin = ["New Meeting notes", "New Spec", "New Research", "New Journal", "New Article", "New Schema", "New Data dictionary", "New Migration plan", "New Decision record"];

test("New Note from Template lists the templates alone, and choosing one hands its name to native", async ({ page }) => {
  await open(page);
  await receive(page, { type: "templates", list: [{ name: "Retro", text: "# $TITLE retro" }] });
  await receive(page, { type: "showPalette" });
  await field(page).fill("from template");
  await expect(rows(page)).toHaveText(["New Note from Template…"]);
  await page.keyboard.press("Enter");
  await expect(rows(page)).toHaveText([...builtin, "New Retro"]);
  await expect(field(page)).toBeFocused();
  await field(page).fill("spec");
  await expect(rows(page)).toHaveText(["New Spec"]);
  await page.keyboard.press("Enter");
  await expect(palette(page)).toHaveCount(0);
  expect(await posted(page, "newNoteFromTemplate")).toEqual([{ type: "newNoteFromTemplate", template: "Spec" }]);
  expect(await posted(page, "paletteClosed")).toEqual([
    { type: "paletteClosed", ran: "page" },
    { type: "paletteClosed", ran: "page" },
  ]);
  expect(await noteText(page)).toBeNull();
});

test("typing a template's name in the whole palette finds its command", async ({ page }) => {
  await open(page);
  await receive(page, { type: "showPalette" });
  await field(page).fill("journal");
  await expect(rows(page)).toHaveText(["New Journal"]);
  await page.keyboard.press("Enter");
  expect(await posted(page, "newNoteFromTemplate")).toEqual([{ type: "newNoteFromTemplate", template: "Journal" }]);
});

test("Esc in the list of templates makes no note", async ({ page }) => {
  await open(page);
  await receive(page, { type: "showPalette" });
  await field(page).fill("from template");
  await page.keyboard.press("Enter");
  await expect(rows(page)).toHaveText(builtin);
  await page.keyboard.press("Escape");
  await expect(palette(page)).toHaveCount(0);
  expect(await posted(page, "newNoteFromTemplate")).toEqual([]);
  await expect(page.locator(".cm-content")).toBeFocused();
});

test("native's insertTemplate puts the named template into the new note, with its title and date and its fields live", async ({ page }) => {
  await open(page, "Plans/Roadmap.md");
  // The search field has the keyboard when native makes the note.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect(page.locator(".cm-content")).not.toBeFocused();
  await receive(page, { type: "runCommand", name: "insertTemplate", text: "Spec" });
  await expect(page.locator(".cm-tooltip-autocomplete li .cm-completionLabel")).toHaveText(["Draft", "In review", "Accepted"]);
  expect(await noteText(page)).toBe("# Roadmap\n\n- Status: Draft\n- Owner: name\n- Date: 2026-11-12\n\n## Problem\n\n\n\n## Goals\n\n## Out of scope\n\n## Design\n\n## Open questions\n");
  await expect(page.locator(".cm-content")).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => getSelection()?.toString() ?? "")).toBe("name");
});

test("the user's own template is found by its name in any case, and one that replaced a built-in one is used", async ({ page }) => {
  await open(page, "Monday.md");
  await receive(page, {
    type: "templates",
    list: [
      { name: "Retro", text: "# $TITLE retro\n" },
      { name: "journal", text: "Dear diary, $DATE\n" },
    ],
  });
  await receive(page, { type: "runCommand", name: "insertTemplate", text: "RETRO" });
  expect(await noteText(page)).toBe("# Monday retro\n");
  await receive(page, { type: "openDocument", id: "Tuesday.md", epoch: 2, text: "", profile: "all" });
  await receive(page, { type: "runCommand", name: "insertTemplate", text: "Journal" });
  expect(await noteText(page)).toBe("Dear diary, 2026-11-12\n");
});

test("a template goes in ahead of any text the note already holds, and replaces none of it", async ({ page }) => {
  await open(page, "Roadmap.md", "kept\n");
  await receive(page, { type: "runCommand", name: "insertTemplate", text: "Journal" });
  expect(await noteText(page)).toBe("# Roadmap\n\n2026-11-12, 09:05\n\nkept\n");
});

test("a read-only note takes no template", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 12, 9, 5));
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Locked.md", epoch: 1, text: "kept\n", profile: "all", readOnly: "Locked in Finder" });
  await receive(page, { type: "runCommand", name: "insertTemplate", text: "Journal" });
  await expect(page.locator(".cm-content")).toHaveText("kept");
  expect(await noteText(page)).toBeNull();
});

test("a key bound to a template's command starts a note from it, once the folder's templates arrive", async ({ page }) => {
  await open(page);
  await receive(page, { type: "bindings", bindings: { "template.new.Retro": [{ key: "j", mods: ["cmd", "alt"] }] } });
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+Alt+j");
  expect(await posted(page, "newNoteFromTemplate")).toEqual([]);
  await receive(page, { type: "templates", list: [{ name: "Retro", text: "r" }] });
  await page.keyboard.press("Meta+Alt+j");
  expect(await posted(page, "newNoteFromTemplate")).toEqual([{ type: "newNoteFromTemplate", template: "Retro" }]);
});

test("a template that is gone by the time the note opens says so and leaves the note empty", async ({ page }) => {
  await open(page);
  await receive(page, { type: "runCommand", name: "insertTemplate", text: "Gone" });
  await expect(page.getByRole("status")).toHaveText("Margin could not find the template Gone.");
  expect(await noteText(page)).toBeNull();
});
