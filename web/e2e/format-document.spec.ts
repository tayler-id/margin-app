import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.6: Format document takes away spaces and blank lines that mean nothing, when the user runs
// it and at no other time.

const messy = "# Title  \n\n\n\nA line   \nthat goes on  \n\n```\ncode  \n```\n\n\nLast\t";
const clean = "# Title\n\nA line  \nthat goes on\n\n```\ncode  \n```\n\nLast\n";

async function open(page: Page, text: string, extra: Record<string, unknown> = {}): Promise<() => Promise<string | null>> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Plan.md", epoch: 1, text, profile: "all", ...extra });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  return async () => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;
}

test("from the palette it formats the whole note as one step that undo takes back, and the caret stays in its word", async ({ page }) => {
  const at = messy.indexOf("Last") + 2;
  const text = await open(page, messy, { selection: { anchor: at, head: at } });
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Format document");
  await page.keyboard.press("Enter");
  expect(await text()).toBe(clean);
  await page.keyboard.type("X");
  expect(await text()).toBe(clean.replace("Last", "LaXst"));
  await page.keyboard.press("Meta+z");
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(messy);
});

test("a save never formats: a note with such spaces is saved as it was written", async ({ page }) => {
  const at = messy.indexOf("Last") + 2;
  const text = await open(page, messy, { selection: { anchor: at, head: at } });
  // An arrow key first, so the editor has put its caret on the page before a letter is typed.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("Z");
  expect(await text()).toBe(messy.replace("Last", "LasZt"));
  // Changing the mode and coming back saves nothing more.
  await receive(page, { type: "setMode", mode: "preview" });
  await receive(page, { type: "setMode", mode: "edit" });
  expect(await text()).toBeNull();
});

test("a note with nothing to take away is not changed, and a read-only note is left alone", async ({ page }) => {
  const tidy = await open(page, clean);
  await receive(page, { type: "runCommand", name: "editor.formatDocument" });
  expect(await tidy()).toBeNull();

  const locked = await open(page, messy, { readOnly: "This file is locked." });
  await receive(page, { type: "runCommand", name: "editor.formatDocument" });
  expect(await locked()).toBeNull();
});
