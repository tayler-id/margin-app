import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M14.6: a name declared above the caret in a calc scope shows in the completion list after two letters.
async function openNote(page: Page, text: string, caret = text.length): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Budget.md", epoch: 1, text, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

async function noteText(page: Page): Promise<string | undefined> {
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  return flushed?.text;
}

const list = (page: Page) => page.locator(".cm-tooltip-autocomplete");
const fence = (...lines: string[]) => ["```calc", ...lines, "```"].join("\n");

test("two letters of a declared name offer it, and Enter writes the whole name", async ({ page }) => {
  const text = fence("monthly rent = $1,900", "", "");
  await openNote(page, text, text.length - 4);
  await page.keyboard.type("mo");
  await expect(list(page).locator("li")).toHaveText(["monthly rent"]);
  await page.keyboard.press("Enter");
  await page.keyboard.type(" / 4");
  expect(await noteText(page)).toBe(fence("monthly rent = $1,900", "", "monthly rent / 4"));
});
