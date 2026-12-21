import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.2: Move block up and Move block down move the block at the caret past the block beside it.

const note = "One.\n\nTwo.\n\nThree.\n";

async function open(page: Page, extra: Record<string, unknown> = {}): Promise<() => Promise<string>> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Plan.md", epoch: 1, text: note, profile: "all", selection: { anchor: 1, head: 1 }, ...extra });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  let last = note;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

test("the keys move the caret's paragraph past the next one, each move is one undo step, and the caret stays in its words", async ({ page }) => {
  const text = await open(page);
  await page.keyboard.press("Control+Shift+Meta+ArrowDown");
  expect(await text()).toBe("Two.\n\nOne.\n\nThree.\n");
  await page.keyboard.press("Control+Shift+Meta+ArrowDown");
  expect(await text()).toBe("Two.\n\nThree.\n\nOne.\n");
  // The last block has nothing below it.
  await page.keyboard.press("Control+Shift+Meta+ArrowDown");
  expect(await text()).toBe("Two.\n\nThree.\n\nOne.\n");
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe("Two.\n\nOne.\n\nThree.\n");
  await page.keyboard.press("Control+Shift+Meta+ArrowUp");
  expect(await text()).toBe("One.\n\nTwo.\n\nThree.\n");
  await page.keyboard.type("X");
  expect(await text()).toBe("OXne.\n\nTwo.\n\nThree.\n");
});

test("both run from the palette, and a read-only note is left alone", async ({ page }) => {
  const text = await open(page);
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Move block down");
  await page.keyboard.press("Enter");
  expect(await text()).toBe("Two.\n\nOne.\n\nThree.\n");
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Move block up");
  await page.keyboard.press("Enter");
  expect(await text()).toBe("One.\n\nTwo.\n\nThree.\n");

  const locked = await open(page, { readOnly: "This file is locked." });
  await page.keyboard.press("Control+Shift+Meta+ArrowDown");
  expect(await locked()).toBe(note);
});
