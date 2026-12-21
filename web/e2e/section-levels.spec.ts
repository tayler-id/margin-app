import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.46: Promote Section and Demote Section move the caret's heading and every heading under it one level.

const note = ["# Plan", "intro", "## One", "one", "### Deep", "deep", "## Two", "two", "# Next", "next"].join("\n");

async function open(page: Page, text: string, caret: number): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Plan.md", epoch: 1, text, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

const textOf = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".cm-line")].map((line) => line.textContent ?? "").join("\n"));
const run = (page: Page, name: "editor.promoteSection" | "editor.demoteSection") => receive(page, { type: "runCommand", name });
const toast = (page: Page) => page.locator(".toast");

test("Demote Section moves the heading and every heading under it down a level, and one undo puts them back", async ({ page }) => {
  await open(page, note, note.indexOf("one"));
  await run(page, "editor.demoteSection");
  expect(await textOf(page)).toBe(["# Plan", "intro", "### One", "one", "#### Deep", "deep", "## Two", "two", "# Next", "next"].join("\n"));
  await page.keyboard.press("Meta+z");
  expect(await textOf(page)).toBe(note);
});

test("Promote Section moves the heading and every heading under it up a level", async ({ page }) => {
  await open(page, note, note.indexOf("deep"));
  await run(page, "editor.promoteSection");
  expect(await textOf(page)).toBe(["# Plan", "intro", "## One", "one", "## Deep", "deep", "## Two", "two", "# Next", "next"].join("\n"));
  await run(page, "editor.promoteSection");
  expect(await textOf(page)).toBe(["# Plan", "intro", "## One", "one", "# Deep", "deep", "## Two", "two", "# Next", "next"].join("\n"));
});

test("a level 1 heading is not promoted, and the notice says why", async ({ page }) => {
  await open(page, note, note.indexOf("intro"));
  await run(page, "editor.promoteSection");
  expect(await textOf(page)).toBe(note);
  await expect(toast(page)).toHaveText("The section's heading is level 1 already.");
});

test("a section with a level 6 heading in it is not demoted, and the notice says why", async ({ page }) => {
  const deep = ["## A", "a", "###### Six", "six", "## B", "b"].join("\n");
  await open(page, deep, deep.indexOf("a\n"));
  await run(page, "editor.demoteSection");
  expect(await textOf(page)).toBe(deep);
  await expect(toast(page)).toHaveText("A heading in the section is level 6 already.");
});

test("a Setext heading stays Setext at levels 1 and 2 and becomes ATX at level 3", async ({ page }) => {
  const setext = ["Title", "=====", "", "text", "", "Sub", "---", "", "more"].join("\n");
  await open(page, setext, setext.indexOf("text"));
  await run(page, "editor.demoteSection");
  expect(await textOf(page)).toBe(["Title", "-----", "", "text", "", "### Sub", "", "more"].join("\n"));
  await run(page, "editor.promoteSection");
  expect(await textOf(page)).toBe(["Title", "=====", "", "text", "", "## Sub", "", "more"].join("\n"));
});

test("a caret before the note's first heading changes nothing and gets a notice", async ({ page }) => {
  const text = ["intro", "", "# Plan", "plan"].join("\n");
  await open(page, text, 0);
  await run(page, "editor.demoteSection");
  expect(await textOf(page)).toBe(text);
  await expect(toast(page)).toHaveText("Put the caret under a heading first.");
});

test("both commands are in the palette under their names", async ({ page }) => {
  await open(page, note, 0);
  await receive(page, { type: "showPalette" });
  const field = page.getByRole("combobox", { name: "Command" });
  await field.fill("section");
  await expect(page.getByRole("option", { name: /Promote Section/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /Demote Section/ })).toBeVisible();
});

test("a heading inside a quote is not one of the section's headings", async ({ page }) => {
  const quoted = ["## One", "> ### Said", "one", "## Two"].join("\n");
  await open(page, quoted, quoted.indexOf("one"));
  await run(page, "editor.demoteSection");
  expect(await textOf(page)).toBe(["### One", "> ### Said", "one", "## Two"].join("\n"));
});
