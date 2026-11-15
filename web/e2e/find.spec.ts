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
const pattern = (page: Page) => page.getByRole("button", { name: "Regular expression" });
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

test("the pattern toggle reads the query as a regular expression that ignores case, and says when one does not compile", async ({ page }) => {
  await openNote(page, "Due 2026-11-13, paid 2025-01-02.\nno date here");
  await page.keyboard.press("Meta+f");
  await expect(pattern(page)).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.type("\\d{4}-\\d\\d");
  await expect(count(page)).toHaveText("No matches");
  await pattern(page).click();
  await expect(pattern(page)).toHaveAttribute("aria-pressed", "true");
  await expect(field(page)).toBeFocused();
  await expect(count(page)).toHaveText("1 of 2");
  await expect(page.locator(".cm-find-match")).toHaveText(["2026-11", "2025-01"]);
  await page.keyboard.press("Enter");
  await expect(count(page)).toHaveText("2 of 2");
  await field(page).fill("^NO");
  await expect(count(page)).toHaveText("1 of 1");
  await expect(page.locator(".cm-find-match")).toHaveText(["no"]);
  await field(page).fill("(due");
  await expect(count(page)).toHaveText("Invalid pattern");
  await expect(page.locator(".cm-find-match")).toHaveCount(0);
  await pattern(page).click();
  await expect(count(page)).toHaveText("No matches");
  await field(page).fill("due");
  await expect(count(page)).toHaveText("1 of 1");
});

test("with the pattern on, Replace and Replace All expand groups from each match, and All is one undo step", async ({ page }) => {
  await openNote(page, "2026-11-13 2025-01-02 1999-12-31");
  await page.keyboard.press("Alt+Meta+f");
  await pattern(page).click();
  await page.keyboard.type("(?<year>\\d{4})-(\\d\\d)-(\\d\\d)");
  await expect(count(page)).toHaveText("1 of 3");
  await replacement(page).fill("$3/$2/$<year>");
  await page.getByRole("button", { name: "Replace", exact: true }).click();
  await expect(count(page)).toHaveText("1 of 2");
  expect(await noteText(page)).toBe("13/11/2026 2025-01-02 1999-12-31");
  await replacement(page).fill("$<year>.$2");
  await page.getByRole("button", { name: "Replace All" }).click();
  await expect(count(page)).toHaveText("No matches");
  expect(await noteText(page)).toBe("13/11/2026 2025.01 1999.12");
  await page.keyboard.press("Escape");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+z");
  expect(await noteText(page)).toBe("13/11/2026 2025-01-02 1999-12-31");
});

test("with the pattern off, Replace All finds the query and writes the replacement as typed, though a pattern would read both as syntax", async ({ page }) => {
  await openNote(page, "a.c abc $1");
  await page.keyboard.press("Alt+Meta+f");
  await page.keyboard.type("a.c");
  await expect(count(page)).toHaveText("1 of 1");
  await replacement(page).fill("$&");
  await page.getByRole("button", { name: "Replace All" }).click();
  expect(await noteText(page)).toBe("$& abc $1");
});

test("⌘G steps through a pattern's matches after the bar closes, and ⌘E escapes the selection while the pattern is on", async ({ page }) => {
  await openNote(page, "a.c abc a.c", 0, 3);
  await page.keyboard.press("Meta+f");
  await pattern(page).click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Meta+e");
  await page.keyboard.press("Meta+g");
  await page.keyboard.type("X");
  expect(await noteText(page)).toBe("a.c abc X");
  await page.keyboard.press("Meta+f");
  await expect(field(page)).toHaveValue("a\\.c");
});

test("⌥⌘R flips the pattern from the editor or the find field, selects the first match from the caret, and keeps the replace row as it was", async ({ page }) => {
  await openNote(page, "x \\d 5 66");
  await page.keyboard.press("Alt+Meta+r");
  await expect(field(page)).toBeFocused();
  await expect(pattern(page)).toHaveAttribute("aria-pressed", "true");
  await expect(replacement(page)).toBeHidden();
  await page.keyboard.type("\\d");
  await expect(count(page)).toHaveText("1 of 3");
  await page.keyboard.press("Alt+Meta+r");
  await expect(field(page)).toBeFocused();
  await expect(pattern(page)).toHaveAttribute("aria-pressed", "false");
  await expect(count(page)).toHaveText("1 of 1");
  await page.keyboard.press("Alt+Meta+r");
  await expect(count(page)).toHaveText("1 of 3");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Alt+Meta+f");
  await page.keyboard.press("Alt+Meta+r");
  await expect(pattern(page)).toHaveAttribute("aria-pressed", "false");
  await expect(replacement(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Alt+Meta+r");
  await expect(pattern(page)).toHaveAttribute("aria-pressed", "true");
  await expect(replacement(page)).toBeHidden();
});

test("the pressed pattern toggle shows a brighter neutral surface, never an accent", async ({ page }) => {
  await openNote(page, "one");
  await page.keyboard.press("Meta+f");
  const look = () =>
    pattern(page).evaluate((button) => {
      const css = getComputedStyle(button);
      return { fill: css.backgroundColor, border: css.borderTopColor, outline: css.outlineStyle };
    });
  const off = await look();
  await pattern(page).click();
  await page.mouse.move(0, 0);
  const on = await look();
  expect(on.fill).not.toBe(off.fill);
  for (const color of [on.fill, on.border]) {
    const [r, g, b] = color.match(/[\d.]+/g)?.map(Number) ?? [];
    expect([r, g]).toEqual([b, b]);
  }
  expect(on.outline).toBe("none");
});
