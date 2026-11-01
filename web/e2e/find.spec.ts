import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

async function openNote(page: Page, text: string, anchor = 0, head = anchor, readOnly?: string): Promise<void> {
  await openEditorPage(page);
  await page.evaluate(() =>
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") (window as unknown as { escapePrevented: boolean }).escapePrevented = event.defaultPrevented;
    }),
  );
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all", selection: { anchor, head }, ...(readOnly ? { readOnly } : {}) });
  await page.locator(".cm-content").focus();
}

/** The note's text: what a flush returns, or the last autosave when that already wrote it. */
async function noteText(page: Page): Promise<string | undefined> {
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (flushed) return flushed.text;
  const saves = (await sent(page)).filter((m) => (m as { type: string }).type === "save") as { text: string }[];
  return saves.at(-1)?.text;
}

const bar = (page: Page) => page.locator(".cm-find");
const field = (page: Page) => page.getByRole("searchbox", { name: "Find" });
const replacement = (page: Page) => page.getByRole("textbox", { name: "Replace with" });
const count = (page: Page) => page.locator(".cm-find-count");
const escapePrevented = (page: Page) => page.evaluate(() => (window as unknown as { escapePrevented?: boolean }).escapePrevented);

test("⌘F opens find with the caret in its field, typing selects the next match and counts them, and Enter and ⇧Enter step and wrap", async ({ page }) => {
  await openNote(page, "one two one three one", 4);
  await page.keyboard.press("Meta+f");
  await expect(field(page)).toBeFocused();
  await page.keyboard.type("one");
  await expect(count(page)).toHaveText("2 of 3");
  await expect(page.locator(".cm-find-match")).toHaveCount(3);
  await page.keyboard.press("Enter");
  await expect(count(page)).toHaveText("3 of 3");
  await page.keyboard.press("Enter");
  await expect(count(page)).toHaveText("1 of 3");
  await page.keyboard.press("Shift+Enter");
  await expect(count(page)).toHaveText("3 of 3");
  await page.keyboard.press("Escape");
  await expect(bar(page)).toBeHidden();
  await expect(page.locator(".cm-find-match")).toHaveCount(0);
  await page.keyboard.type("X");
  expect(await noteText(page)).toBe("one two one three X");
});

test("⌘G and ⇧⌘G move between matches in the editor after the bar closes", async ({ page }) => {
  await openNote(page, "a1 a2 a3");
  await page.keyboard.press("Meta+f");
  await page.keyboard.type("a");
  await page.keyboard.press("Escape");
  for (const key of ["Meta+g", "Meta+g", "Meta+g", "Meta+Shift+g"]) await page.keyboard.press(key);
  await page.keyboard.type("X");
  expect(await noteText(page)).toBe("a1 a2 X3");
});

test("⌘E puts the selection in the find field, and ⌘G finds its next occurrence", async ({ page }) => {
  await openNote(page, "two one two", 0, 3);
  await page.keyboard.press("Meta+e");
  await page.keyboard.press("Meta+g");
  await page.keyboard.type("X");
  expect(await noteText(page)).toBe("two one X");
  await page.keyboard.press("Meta+f");
  await expect(field(page)).toHaveValue("two");
});

test("⌥⌘F shows replace, Replace changes the current match and moves on, and Replace All changes every match in one undo step", async ({ page }) => {
  await openNote(page, "cat cat cat");
  await page.keyboard.press("Alt+Meta+f");
  await expect(field(page)).toBeFocused();
  await page.keyboard.type("cat");
  await replacement(page).fill("dog");
  await page.getByRole("button", { name: "Replace", exact: true }).click();
  await expect(count(page)).toHaveText("1 of 2");
  expect(await noteText(page)).toBe("dog cat cat");
  await page.getByRole("button", { name: "Replace All" }).click();
  await expect(count(page)).toHaveText("No matches");
  expect(await noteText(page)).toBe("dog dog dog");
  await page.keyboard.press("Escape");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+z");
  expect(await noteText(page)).toBe("dog cat cat");
});

test("Esc closes the bar first, from its field or from the editor, and passes on when the bar is closed", async ({ page }) => {
  await openNote(page, "one");
  await page.keyboard.press("Meta+f");
  await page.keyboard.press("Escape");
  await expect(bar(page)).toBeHidden();
  expect(await escapePrevented(page)).toBe(true);
  await page.keyboard.press("Meta+f");
  await page.keyboard.type("one");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Escape");
  await expect(bar(page)).toBeHidden();
  expect(await escapePrevented(page)).toBe(true);
  // The match stays selected, and Esc still goes on to native rather than collapsing it.
  await page.keyboard.press("Escape");
  expect(await escapePrevented(page)).toBe(false);
});

test("find ignores case and diacritics as note search does, and says when nothing matches", async ({ page }) => {
  await openNote(page, "Café cafe CAFE");
  await page.keyboard.press("Meta+f");
  await page.keyboard.type("cafe");
  await expect(count(page)).toHaveText("1 of 3");
  await field(page).fill("zzz");
  await expect(count(page)).toHaveText("No matches");
});

test("the find field shows focus with a neutral surface, never an accent ring or border", async ({ page }) => {
  await openNote(page, "one");
  await page.keyboard.press("Meta+f");
  const style = await field(page).evaluate((input) => {
    const css = getComputedStyle(input);
    return { outline: css.outlineStyle, border: css.borderTopColor, shadow: css.boxShadow };
  });
  expect(style.outline).toBe("none");
  const [r, g, b] = style.border.match(/[\d.]+/g)?.map(Number) ?? [];
  expect([r, g]).toEqual([b, b]);
  expect(style.shadow).toBe("none");
});

test("a read-only note can be searched but not changed", async ({ page }) => {
  await openNote(page, "cat cat", 0, 0, "Margin can only edit UTF-8 and UTF-16 files.");
  await page.keyboard.press("Alt+Meta+f");
  await page.keyboard.type("cat");
  await expect(count(page)).toHaveText("1 of 2");
  await expect(page.getByRole("button", { name: "Replace", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Replace All" })).toBeDisabled();
});

test("native can open find with a query, as make shot does", async ({ page }) => {
  await openNote(page, "one two one");
  await receive(page, { type: "runCommand", name: "find", text: "one" });
  await expect(field(page)).toHaveValue("one");
  await expect(count(page)).toHaveText("1 of 2");
});
