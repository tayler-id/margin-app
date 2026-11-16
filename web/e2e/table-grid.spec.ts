import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M33.2 in the built page: with Edit Without Marks on, a pipe table draws as a grid with the caret
// in it. Typing in a cell, Tab past the last cell and Add Table Column After change only what they
// should, and every other cell keeps its bytes.

// A flush answers null when nothing is unsaved, which the assertion then shows.
const fileText = async (page: Page): Promise<string | null> => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;
const table = "intro\n\n| a | b |\n| --- | --- |\n| c | d |\n\nend";

async function palette(page: Page, title: string): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill(title);
  await expect(page.getByRole("option", { name: new RegExp(`^${title}`) }).first()).toBeVisible();
  await page.keyboard.press("Enter");
}

async function open(page: Page, caret: number): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: true, remoteImages: false, hideSyntax: true, editWithoutMarks: true } });
  await receive(page, { type: "openDocument", id: "Grid.md", epoch: 1, text: table, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

test("the table draws as a grid with the caret in it: hairline pipes, a heavier header and the dashes folded", async ({ page }) => {
  await open(page, table.indexOf("c") + 1);
  await expect(page.locator(".cm-grid-pipe")).toHaveCount(6);
  // The highlighter's own span inside the pipe is what gives the glyph its color.
  expect(await page.locator(".cm-grid-pipe").first().evaluate((node) => getComputedStyle(node.querySelector("*") ?? node).color)).toBe("rgba(0, 0, 0, 0)");
  expect(await page.locator(".cm-line.cm-grid-head").evaluate((node) => getComputedStyle(node).fontWeight)).toBe("600");
  await expect(page.locator(".cm-line.cm-grid-dashes")).toHaveCount(1);
  const folded = await page.locator(".cm-line.cm-grid-dashes").boundingBox();
  if (!folded) throw new Error("no line of dashes");
  expect(folded.height).toBeLessThan(4);
});

test("typing in a cell, a typed pipe, Tab past the last cell and Add Table Column After keep every other cell's bytes", async ({ page }) => {
  await open(page, table.indexOf("c") + 1);
  await page.keyboard.type("X|");
  expect(await fileText(page)).toBe("intro\n\n| a | b |\n| --- | --- |\n| cX\\| | d |\n\nend");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.type("e");
  expect(await fileText(page)).toBe("intro\n\n| a | b |\n| --- | --- |\n| cX\\| | d |\n| e |  |\n\nend");
  await palette(page, "Add Table Column After");
  expect(await fileText(page)).toBe("intro\n\n| a |  | b |\n| --- | --- | --- |\n| cX\\| |  | d |\n| e |  |  |\n\nend");
});

test("one press goes from the end of a cell to the next, Backspace at a cell's start takes nothing, and up from the header row leaves the grid", async ({ page }) => {
  await open(page, table.indexOf("a") + 1);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("!");
  expect(await fileText(page)).toBe("intro\n\n| a | !b |\n| --- | --- |\n| c | d |\n\nend");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  expect(await fileText(page)).toBe("intro\n\n| a | b |\n| --- | --- |\n| c | d |\n\nend");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.type("?");
  expect(await fileText(page)).toBe("intro\n?\n| a | b |\n| --- | --- |\n| c | d |\n\nend");
});
