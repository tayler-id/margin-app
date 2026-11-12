import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M18.1: Tab and Shift-Tab run the table in web/src/editor/tab.ts. What each key does in a note
// that can change is in smart-lists.spec.ts, which this box left as it was.

const text = "- a\n  - b\n  - c";

/** Opens the list with the caret at its end, presses the key, and gives the changed text, or null when nothing changed. */
async function press(page: Page, key: string, epoch: number, readOnly?: string): Promise<string | null> {
  await receive(page, {
    type: "openDocument",
    id: `Note ${epoch}.md`,
    epoch,
    text,
    profile: "all",
    selection: { anchor: text.length, head: text.length },
    ...(readOnly ? { readOnly } : {}),
  });
  await page.locator(".cm-content").focus();
  await page.keyboard.press(key);
  await expect(page.locator(".cm-content")).toBeFocused();
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  return flushed?.text ?? null;
}

test("a read-only note takes neither Tab nor Shift-Tab, and focus stays in the editor", async ({ page }) => {
  await openEditorPage(page);
  expect(await press(page, "Tab", 1)).toBe("- a\n  - b\n    - c");
  expect(await press(page, "Shift+Tab", 2)).toBe("- a\n  - b\n- c");
  expect(await press(page, "Tab", 3, "Locked in Finder")).toBeNull();
  expect(await press(page, "Shift+Tab", 4, "Locked in Finder")).toBeNull();
});
