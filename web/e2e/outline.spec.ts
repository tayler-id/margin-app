import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

const note = "# Groceries\n\nmilk\n\n## Dairy\n\ncheese\n\nPlans\n-----\n\n### Café ideas ##\n\ntext";

async function openNote(page: Page, text: string, anchor = 0, head = anchor): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all", selection: { anchor, head } });
  await page.locator(".cm-content").focus();
}

/** The note's text: what a flush returns, or the last autosave when that already wrote it. */
async function noteText(page: Page): Promise<string | undefined> {
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (flushed) return flushed.text;
  const saves = (await sent(page)).filter((m) => (m as { type: string }).type === "save") as { text: string }[];
  return saves.at(-1)?.text;
}

const outline = (page: Page) => page.getByRole("listbox", { name: "Headings" });
const filter = (page: Page) => page.getByRole("combobox", { name: "Jump to heading" });

test("⌘⇧O lists the note's headings by level, typing filters them, and Enter jumps to the end of the heading", async ({ page }) => {
  await openNote(page, note);
  await page.keyboard.press("Meta+Shift+o");
  await expect(filter(page)).toBeFocused();
  await expect(outline(page).getByRole("option")).toHaveText(["Groceries 7 words", "Dairy 1 word", "Plans 3 words", "Café ideas 1 word"], { useInnerText: true });
  expect(await outline(page).getByRole("option").evaluateAll((items) => items.map((item) => item.getAttribute("data-level")))).toEqual(["1", "2", "2", "3"]);
  await page.keyboard.type("cafe");
  await expect(outline(page).getByRole("option")).toHaveText(["Café ideas 1 word"], { useInnerText: true });
  await page.keyboard.press("Enter");
  await expect(outline(page)).toBeHidden();
  await page.keyboard.type("!");
  expect(await noteText(page)).toBe(note.replace("Café ideas ##", "Café ideas! ##"));
});

test("arrow keys choose a heading, a click jumps to one, and Esc closes the outline where the caret was", async ({ page }) => {
  await openNote(page, note);
  await page.keyboard.press("Meta+Shift+o");
  await page.keyboard.press("ArrowDown");
  await expect(outline(page).getByRole("option", { selected: true })).toHaveText("Dairy 1 word", { useInnerText: true });
  await page.keyboard.press("ArrowUp");
  await expect(outline(page).getByRole("option", { selected: true })).toHaveText("Groceries 7 words", { useInnerText: true });
  await page.keyboard.press("Escape");
  await expect(outline(page)).toBeHidden();
  await page.keyboard.type("^");
  expect(await noteText(page)).toBe(`^${note}`);
  await page.keyboard.press("Meta+Shift+o");
  await outline(page).getByRole("option", { name: "Plans" }).click();
  await page.keyboard.type("!");
  expect(await noteText(page)).toBe(`^${note}`.replace("Plans\n", "Plans!\n"));
});

test("a note without headings says so", async ({ page }) => {
  await openNote(page, "just text");
  await page.keyboard.press("Meta+Shift+o");
  await expect(page.locator(".cm-outline-empty")).toHaveText("No headings");
});

test("the footer counts the note, or the selection when there is one, and follows typing", async ({ page }) => {
  await openNote(page, "one two three", 13);
  const counts = page.locator(".counts");
  await expect(counts).toHaveText("3 words · 13 characters · 1 min read");
  await page.keyboard.type(" four");
  await expect(counts).toHaveText("4 words · 18 characters · 1 min read");
  await receive(page, { type: "openDocument", id: "Other.md", epoch: 2, text: "one two three", profile: "all", selection: { anchor: 4, head: 7 } });
  await expect(counts).toHaveText("Selection1 word · 3 characters · 1 min read");
  await expect(page.locator(".counts-scope")).toHaveText("Selection");
  await receive(page, { type: "openDocument", id: "Empty.md", epoch: 3, text: "", profile: "all" });
  await expect(counts).toHaveText("0 words · 0 characters");
});

test("setSettings sets the editor and preview text size, and preview headings scale with it", async ({ page }) => {
  await openNote(page, "# Title\n\nbody `code`\n\n```\nfenced\n```");
  await receive(page, { type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 18, lineNumbers: false, spellCheck: true, remoteImages: true, hideSyntax: false } });
  expect(await page.locator(".cm-content").evaluate((node) => getComputedStyle(node).fontSize)).toBe("18px");
  await receive(page, { type: "setMode", mode: "preview" });
  const size = (selector: string) => page.locator(`.preview ${selector}`).first().evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  await expect.poll(() => size("p")).toBe(18);
  expect(Math.round((await size("h1")) * 10) / 10).toBe(28.3);
  expect(Math.round((await size("code")) * 10) / 10).toBe(16.1);
  expect(Math.round((await size("pre code")) * 10) / 10).toBe(16.1);
});

test("native can open the outline, as make shot does", async ({ page }) => {
  await openNote(page, note);
  await receive(page, { type: "runCommand", name: "outline" });
  await expect(outline(page).getByRole("option")).toHaveCount(4);
});

// M24.29: each heading's row counts its section's words, from the line after it to the next heading of its level or above.
test("each heading shows its section's words, and typing in a section changes its count", async ({ page }) => {
  await openNote(page, note, note.indexOf("cheese") + "cheese".length);
  await page.keyboard.press("Meta+Shift+o");
  await expect(outline(page).locator(".cm-list-detail")).toHaveText(["7 words", "1 word", "3 words", "1 word"]);
  await page.keyboard.press("Escape");
  await page.keyboard.type(" and butter");
  await page.keyboard.press("Meta+Shift+o");
  await expect(outline(page).locator(".cm-list-detail")).toHaveText(["9 words", "3 words", "3 words", "1 word"]);
});
