import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

async function openSplit(page: Page, text: string, readOnly?: string): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Folder/Tasks.md", epoch: 1, text, profile: "all", ...(readOnly ? { readOnly } : {}) });
  await receive(page, { type: "setMode", mode: "split" });
}

const editorText = (page: Page) => page.locator(".cm-content").evaluate((content) => [...content.querySelectorAll(".cm-line")].map((line) => line.textContent).join("\n"));
// A parent item's text includes its nested items, so the innermost match, which comes last, is the item itself.
const box = (page: Page, label: string) => page.locator("article.preview li", { hasText: label }).last().locator("input[type=checkbox]").first();
const posted = async (page: Page) => (await sent(page)).filter((m) => ["openLink", "openWikiLink"].includes((m as { type: string }).type));

const tasks = "# Tasks\n\nIntro paragraph.\n\n- [ ] first\n- [x] second\n  - [ ] nested\n\n> - [ ] quoted\n";

test("clicking a task checkbox in the preview toggles that task in the source, and clicking again toggles it back", async ({ page }) => {
  await openSplit(page, tasks);
  await expect(box(page, "nested")).not.toBeChecked();
  await box(page, "nested").click();
  await expect.poll(() => editorText(page)).toContain("  - [x] nested");
  await expect(box(page, "nested")).toBeChecked();
  await box(page, "second").click();
  await box(page, "quoted").click();
  await expect.poll(() => editorText(page)).toBe("# Tasks\n\nIntro paragraph.\n\n- [ ] first\n- [ ] second\n  - [x] nested\n\n> - [x] quoted\n");
  await box(page, "nested").click();
  await expect.poll(() => editorText(page)).toContain("  - [ ] nested");
});

test("a read-only note keeps its tasks as they are", async ({ page }) => {
  await openSplit(page, tasks, "Read-only for this test.");
  await box(page, "first").click({ force: true });
  await page.waitForTimeout(200);
  expect(await editorText(page)).toBe(tasks);
});

test("clicking links in the preview posts them to native as the editor's ⌘-click would, and the preview stays where it is", async ({ page }) => {
  await openSplit(page, "[site](https://example.com/a) [sibling](../Other/Note.md#part) [[Other Note#Part|alias]] and ![[Doc.pdf]]\n");
  const url = page.url();
  await page.locator("article.preview a", { hasText: "site" }).click();
  await page.locator("article.preview a", { hasText: "sibling" }).click();
  await page.locator("article.preview a", { hasText: "alias" }).click();
  await page.locator("article.preview a", { hasText: "Doc.pdf" }).click();
  await expect.poll(() => posted(page)).toEqual([
    { type: "openLink", href: "https://example.com/a" },
    { type: "openLink", href: "../Other/Note.md#part" },
    { type: "openWikiLink", target: "Other Note#Part", create: true },
    { type: "openWikiLink", target: "Doc.pdf", create: false },
  ]);
  expect(page.url()).toBe(url);
});

// WebKit's own fragment navigation scrolls the same way, so this guards the click router, which
// cancels every link's default action and must scroll for a fragment itself.
test("a link to a heading in the note scrolls the preview to it and posts nothing", async ({ page }) => {
  await openSplit(page, `[jump](#far-away)\n\n${"Filler paragraph.\n\n".repeat(80)}## Far away\n\n${"After it.\n\n".repeat(40)}`);
  await page.locator("article.preview a", { hasText: "jump" }).click();
  await expect.poll(() => page.locator("article.preview h2").evaluate((heading) => Math.round(heading.getBoundingClientRect().top - heading.closest("article")!.getBoundingClientRect().top))).toBeLessThan(40);
  expect(await posted(page)).toEqual([]);
});
