import { expect, test } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.58: native saves the image Insert Image… chose and asks the page, with runCommand, to put in its link.

test("runCommand insertImage puts the image's link in at the caret, relative to the note, as one undo step", async ({ page }) => {
  await openEditorPage(page);
  const text = "# Pier\n\nAt dusk.\n";
  await receive(page, { type: "openDocument", id: "Trip/Pier.md", epoch: 1, text, profile: "all", selection: { anchor: text.length - 1, head: text.length - 1 } });
  await page.locator(".cm-content").focus();
  await receive(page, { type: "runCommand", name: "insertImage", text: "attachments/2026-11-14 10.30.00.jpg" });
  const after = ((await receive(page, { type: "flush" })) as { text: string }).text;
  expect(after).toBe("# Pier\n\nAt dusk.![](../attachments/2026-11-14%2010.30.00.jpg)\n");
  await page.keyboard.press("Meta+z");
  expect(((await receive(page, { type: "flush" })) as { text: string }).text).toBe(text);
});
