import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M33.1 in the built page: with Edit Without Marks on, the caret's line hides its marks too, the
// caret steps over each hidden mark in one press, and Backspace and typing at their edges leave
// every other byte of the note as it was.

const settings = (hideSyntax: boolean, editWithoutMarks: boolean) => ({ type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: true, remoteImages: false, hideSyntax, editWithoutMarks } });
const firstLine = (page: Page) => page.locator(".cm-line").first();
// A flush answers null when nothing is unsaved, which the assertion then shows.
const fileText = async (page: Page): Promise<string | null> => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;

test("the caret's line hides its marks, Home goes to the text, and Backspace and typing keep every other mark", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, settings(true, true));
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text: "## A **bold** title\n\nnext", profile: "all", selection: { anchor: 3, head: 3 } });
  await expect(firstLine(page)).toHaveText("A bold title");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("End");
  await page.keyboard.type("!");
  expect(await fileText(page)).toBe("## A **bold** title!\n\nnext");
  await page.keyboard.press("Home");
  await page.keyboard.type("X");
  expect(await fileText(page)).toBe("## XA **bold** title!\n\nnext");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  expect(await fileText(page)).toBe("A **bold** title!\n\nnext");
  await expect(firstLine(page)).toHaveText("A bold title!");
});

test("one arrow press steps over a hidden mark, and from inside bold text the next letter is bold", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, settings(true, true));
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text: "A **bold** word", profile: "all", selection: { anchor: 0, head: 0 } });
  await page.locator(".cm-content").focus();
  for (const _ of [1, 2, 3]) await page.keyboard.press("ArrowRight");
  await page.keyboard.type("Y");
  expect(await fileText(page)).toBe("A **Ybold** word");
  for (const _ of [1, 2, 3, 4]) await page.keyboard.press("ArrowRight");
  await page.keyboard.type("!");
  expect(await fileText(page)).toBe("A **Ybold!** word");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Backspace");
  expect(await fileText(page)).toBe("A **Ybold** word");
});

test("with it off the caret's line shows its marks, and with hidden syntax off it does nothing", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, settings(true, false));
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text: "## A **bold** title", profile: "all", selection: { anchor: 3, head: 3 } });
  await expect(firstLine(page)).toHaveText("## A **bold** title");
  await receive(page, settings(false, true));
  await expect(firstLine(page)).toHaveText("## A **bold** title");
  await receive(page, settings(true, true));
  await expect(firstLine(page)).toHaveText("A bold title");
});
