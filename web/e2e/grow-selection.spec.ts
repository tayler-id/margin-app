import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.1: Expand Selection takes the next larger thing around the selection, and Shrink Selection
// goes back the way it came.

// The page gives a selection as the text it draws, and a list draws its marks apart from its words, so this note has none. The unit tests hold lists, tables and code.
const note = "# Plan\n\nFirst sentence here. Second one, with a comma. Third!\n\nA second paragraph.\n\n# Other\n\nLast words.\n";
const plan = "# Plan\n\nFirst sentence here. Second one, with a comma. Third!\n\nA second paragraph.";

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Plan.md", epoch: 1, text: note, profile: "all", selection: { anchor: note.indexOf("comma") + 2, head: note.indexOf("comma") + 2 } });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
}

const selected = (page: Page) => page.evaluate(() => document.getSelection()?.toString() ?? "");
const expand = (page: Page) => page.keyboard.press("Control+Shift+Meta+ArrowRight");
const shrink = (page: Page) => page.keyboard.press("Control+Shift+Meta+ArrowLeft");

test("the key grows the selection a step at a time, and the other key goes back the way it came", async ({ page }) => {
  await open(page);
  const grown: string[] = [];
  for (let step = 0; step < 5; step += 1) {
    await expand(page);
    grown.push(await selected(page));
  }
  expect(grown).toEqual(["comma", "Second one, with a comma.", "First sentence here. Second one, with a comma. Third!", plan, note]);
  // The whole note has nothing larger, so one more changes nothing.
  await expand(page);
  expect(await selected(page)).toBe(note);
  const back: string[] = [];
  for (let step = 0; step < 6; step += 1) {
    await shrink(page);
    back.push(await selected(page));
  }
  // The last two are the caret it began from, which selects nothing, and a press with nothing left to go back to.
  expect(back).toEqual([plan, "First sentence here. Second one, with a comma. Third!", "Second one, with a comma.", "comma", "", ""]);
  // The caret is where it was, so a letter typed now goes into the word.
  await page.keyboard.type("X");
  const flushed = (await receive(page, { type: "flush" })) as { text: string };
  expect(flushed.text).toContain("with a coXmma.");
});

test("a move of the caret or an edit forgets the way back", async ({ page }) => {
  await open(page);
  await expand(page);
  await expand(page);
  expect(await selected(page)).toBe("Second one, with a comma.");
  await page.keyboard.press("ArrowRight");
  await shrink(page);
  expect(await selected(page)).toBe("");
  // After an edit the next step starts from the caret again.
  await page.keyboard.type(" So");
  await expand(page);
  expect(await selected(page)).toBe("So");
  await page.keyboard.type("Then");
  await shrink(page);
  expect(await selected(page)).toBe("");
});

test("both run from the palette", async ({ page }) => {
  await open(page);
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Expand selection");
  await page.keyboard.press("Enter");
  expect(await selected(page)).toBe("comma");
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Expand selection");
  await page.keyboard.press("Enter");
  expect(await selected(page)).toBe("Second one, with a comma.");
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Shrink selection");
  await page.keyboard.press("Enter");
  expect(await selected(page)).toBe("comma");
});
