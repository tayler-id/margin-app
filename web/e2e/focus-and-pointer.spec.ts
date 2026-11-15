import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.361: WCAG 2.2's 2.4.11, focus never wholly hidden, and 2.5.7, each drag done with one pointer
// and no drag as well.

const note = "One.\n\nTwo.\n\nThree.\n\nFour.\n";

async function open(page: Page, text = note, caret = 0): Promise<() => Promise<string>> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Plan.md", epoch: 1, text, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-line").first().waitFor();
  let last = text;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

const menu = (page: Page) => page.getByRole("menu", { name: "Move block" });

/** Puts the pointer on the handle beside the line that holds `words`, and clicks it without moving. */
async function clickHandle(page: Page, words: string): Promise<void> {
  const over = await page.locator(".cm-line", { hasText: words }).first().boundingBox();
  if (!over) throw new Error(`no line holds ${words}`);
  await page.mouse.move(over.x + 60, over.y + over.height / 2);
  const handle = page.locator(".cm-drag-handle");
  await expect(handle).toBeVisible();
  const at = await handle.boundingBox();
  if (!at) throw new Error("the handle has no box");
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.up();
}

test("a click on the handle, with no drag, opens Move Up and Move Down, and each moves the block as one undo step", async ({ page }) => {
  const text = await open(page);
  await clickHandle(page, "Two.");
  await expect(menu(page)).toBeVisible();
  await expect(menu(page).getByRole("menuitem")).toHaveText(["Move Up", "Move Down"]);
  await menu(page).getByRole("menuitem", { name: "Move Down" }).click();
  await expect(menu(page)).toHaveCount(0);
  expect(await text()).toBe("One.\n\nThree.\n\nTwo.\n\nFour.\n");
  await clickHandle(page, "Two.");
  await menu(page).getByRole("menuitem", { name: "Move Up" }).click();
  expect(await text()).toBe(note);
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe("One.\n\nThree.\n\nTwo.\n\nFour.\n");
});

test("the first block's Move Up and the last block's Move Down are off, and Escape closes the menu", async ({ page }) => {
  const text = await open(page);
  await clickHandle(page, "One.");
  await expect(menu(page).getByRole("menuitem", { name: "Move Up" })).toBeDisabled();
  await expect(menu(page).getByRole("menuitem", { name: "Move Down" })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  await clickHandle(page, "Four.");
  await expect(menu(page).getByRole("menuitem", { name: "Move Down" })).toBeDisabled();
  expect(await text()).toBe(note);
});

test("each menu row is at least 24 pixels tall", async ({ page }) => {
  await open(page);
  await clickHandle(page, "Two.");
  await expect(menu(page).getByRole("menuitem")).toHaveCount(2);
  for (const row of await menu(page).getByRole("menuitem").all()) expect((await row.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(24);
});

const long = Array.from({ length: 80 }, (_, i) => `Line ${i + 1} of the harbour plan.`).join("\n\n") + "\n";

test("the caret's line stays above the footer as the caret walks down a long note", async ({ page }) => {
  await open(page, long, 0);
  await page.locator(".cm-content").focus();
  // Down past the bottom of the panel, so the editor scrolls with the caret's line at its foot.
  for (let i = 0; i < 40; i += 1) await page.keyboard.press("ArrowDown");
  const [caret, footer] = await Promise.all([page.locator(".cm-line", { hasText: "Line 21 of" }).boundingBox(), page.locator("footer.counts").boundingBox()]);
  expect(caret && footer && caret.y + caret.height <= footer.y + 0.5, "the line ends above the footer").toBe(true);
  expect(caret && caret.y + caret.height > (footer?.y ?? 0) - 120, "the line is near the footer, where a footer over the editor would hide it").toBe(true);
});

test("a match at the note's top sits below the find bar", async ({ page }) => {
  await open(page, long, long.length - 1);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+f");
  await page.keyboard.type("Line 1 of");
  await page.keyboard.press("Enter");
  const [match, bar] = await Promise.all([page.locator(".cm-find-current").first().boundingBox(), page.locator(".cm-panels-top").boundingBox()]);
  expect(match && bar && match.y >= bar.y + bar.height - 0.5, "the current match is below the bar").toBe(true);
});

/** Whether the row sits wholly inside the list that scrolls it. */
async function shown(page: Page, row: string, list: string): Promise<boolean> {
  const [a, b] = await Promise.all([page.locator(row).boundingBox(), page.locator(list).boundingBox()]);
  return a !== null && b !== null && a.y >= b.y - 0.5 && a.y + a.height <= b.y + b.height + 0.5;
}

test("the palette's chosen row stays in its list down to the last", async ({ page }) => {
  await open(page);
  await receive(page, { type: "showPalette" });
  const count = await page.getByRole("option").count();
  for (let i = 0; i < count; i += 1) await page.keyboard.press("ArrowDown");
  expect(await shown(page, "[role=option][aria-selected=true]", "[role=listbox]")).toBe(true);
});

test("the slash menu's chosen row stays in its list down to the last", async ({ page }) => {
  await open(page, "One.\n\n", 6);
  await page.locator(".cm-content").focus();
  await page.keyboard.type("/");
  const rows = page.locator(".cm-tooltip-autocomplete li");
  await expect(rows.first()).toBeVisible();
  const count = await rows.count();
  for (let i = 1; i < count; i += 1) await page.keyboard.press("ArrowDown");
  expect(await shown(page, ".cm-tooltip-autocomplete li[aria-selected]", ".cm-tooltip-autocomplete ul")).toBe(true);
});
