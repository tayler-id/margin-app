import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

const noteIds = ["Groceries.md", "Home/Plans.md", "Ideas.md", "Journal/2026-10-31.md", "Work/Plans.md"];

async function openNote(page: Page, text: string, caret = text.length, profile = "all"): Promise<void> {
  await openEditorPage(page, { noteIds });
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile, selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

async function noteText(page: Page): Promise<string | undefined> {
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  return flushed?.text;
}

const list = (page: Page) => page.locator(".cm-tooltip-autocomplete");

test("typing [[ lists note titles, typing filters them, and Enter inserts the wikilink", async ({ page }) => {
  await openNote(page, "See ");
  await page.keyboard.type("[[gro");
  await expect(list(page).locator("li")).toHaveText(["Groceries"]);
  await page.keyboard.press("Enter");
  await page.keyboard.type("!");
  await expect(list(page)).toBeHidden();
  expect(await noteText(page)).toBe("See [[Groceries]]!");
});

test("two notes with one title show their folders and link by path", async ({ page }) => {
  await openNote(page, "");
  await page.keyboard.type("[[plans");
  await expect(list(page).locator("li")).toHaveText(["PlansHome", "PlansWork"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  expect(await noteText(page)).toBe("[[Work/Plans]]");
});

test("closing brackets already after the caret are not doubled", async ({ page }) => {
  await openNote(page, "See [[]] now", 6);
  await page.keyboard.type("gro");
  await expect(list(page).locator("li")).toHaveText(["Groceries"]);
  await page.keyboard.press("Enter");
  await page.keyboard.type("!");
  expect(await noteText(page)).toBe("See [[Groceries]]! now");
});

test("Esc closes the list and keeps what was typed", async ({ page }) => {
  await openNote(page, "");
  await page.keyboard.type("[[gro");
  await expect(list(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list(page)).toBeHidden();
  expect(await noteText(page)).toBe("[[gro");
});

test("no list opens inside code or in a flavor without wikilinks", async ({ page }) => {
  await openNote(page, "``", 1);
  await page.keyboard.type("[[gro");
  await page.waitForTimeout(400);
  await expect(list(page)).toBeHidden();
  await receive(page, { type: "openDocument", id: "Fenced.md", epoch: 2, text: "```\n\n```", profile: "all", selection: { anchor: 4, head: 4 } });
  await page.locator(".cm-content").focus();
  await page.keyboard.type("[[gro");
  await page.waitForTimeout(400);
  await expect(list(page)).toBeHidden();
  await receive(page, { type: "openDocument", id: "Plain.md", epoch: 3, text: "", profile: "commonmark" });
  await page.locator(".cm-content").focus();
  await page.keyboard.type("[[gro");
  await page.waitForTimeout(400);
  await expect(list(page)).toBeHidden();
});

test("the page asks native for the notes once each time the list opens", async ({ page }) => {
  await openNote(page, "");
  await page.keyboard.type("[[");
  await expect(list(page).locator("li")).toHaveCount(5);
  for (const letter of "groc") {
    await page.keyboard.type(letter);
    await page.waitForTimeout(150);
  }
  await expect(list(page).locator("li")).toHaveText(["Groceries"]);
  const asked = (await sent(page)).filter((m) => (m as { type: string }).type === "listNotes");
  expect(asked).toEqual([{ type: "listNotes" }]);
});

test("the chosen title shows on a neutral surface, not an accent color", async ({ page }) => {
  await openNote(page, "");
  await page.keyboard.type("[[i");
  const selected = list(page).locator("li[aria-selected]");
  await expect(selected).toHaveText("Ideas");
  const [r, g, b] = (await selected.evaluate((li) => getComputedStyle(li).backgroundColor)).match(/[\d.]+/g)?.map(Number) ?? [];
  expect(r).toBe(g);
  expect(g).toBe(b);
});

/**
 * A point on the character at `index` in `needle`, found through the editor's text nodes,
 * `fraction` of the way across it.
 */
async function pointAt(page: Page, needle: string, index: number, fraction: number): Promise<{ x: number; y: number }> {
  return page.evaluate(({ needle, index, fraction }) => {
    const root = document.querySelector(".cm-content");
    if (!root) throw new Error("no editor content");
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(needle) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at + index);
      range.setEnd(node, at + index + 1);
      const box = range.getBoundingClientRect();
      return { x: box.left + box.width * fraction, y: box.top + box.height / 2 };
    }
    throw new Error(`no text node holds ${needle}`);
  }, { needle, index, fraction });
}

async function click(page: Page, needle: string, meta: boolean, index = 0, fraction = 0.5): Promise<void> {
  const { x, y } = await pointAt(page, needle, index, fraction);
  if (meta) await page.keyboard.down("Meta");
  await page.mouse.click(x, y);
  if (meta) await page.keyboard.up("Meta");
}

const links = async (page: Page) => (await sent(page)).filter((m) => /^open(Wiki)?Link$/.test((m as { type: string }).type));

test("⌘-click on a link in the editor opens it the way a click in the preview does", async ({ page }) => {
  const text = [
    "[docs](https://example.com)",
    "[[Groceries]] and [[Plans|my plans]] and [[Plans#Week]]",
    "![[Pic.png]]",
    "bare https://commonmark.org/help",
    "angle <https://angle.example>",
    "[rel](Notes/Other.md)",
    "plain words",
  ].join("\n\n");
  await openNote(page, text, 0);
  for (const needle of ["docs", "Groceries", "my plans", "Week", "Pic.png", "commonmark", "angle.example", "rel", "Other.md"]) await click(page, needle, true);
  // The right edge of a link's last character still opens it.
  await click(page, "help", true, 3, 0.85);
  expect(await links(page)).toEqual([
    { type: "openLink", href: "https://example.com" },
    { type: "openWikiLink", target: "Groceries", create: true },
    { type: "openWikiLink", target: "Plans", create: true },
    { type: "openWikiLink", target: "Plans#Week", create: true },
    { type: "openWikiLink", target: "Pic.png", create: false },
    { type: "openLink", href: "https://commonmark.org/help" },
    { type: "openLink", href: "https://angle.example" },
    { type: "openLink", href: "Notes/Other.md" },
    { type: "openLink", href: "Notes/Other.md" },
    { type: "openLink", href: "https://commonmark.org/help" },
  ]);
});

test("a plain click on a link moves the caret, and ⌘-click off a link opens nothing", async ({ page }) => {
  await openNote(page, "[docs](https://example.com) and plain words\n\nbare https://commonmark.org", 0);
  await click(page, "docs", false);
  await click(page, "plain", true);
  // The right edge of the space before a URL is not the URL.
  await click(page, "bare ", true, 4, 0.85);
  expect(await links(page)).toEqual([]);
});
