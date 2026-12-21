import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { openEditorPage, receive, sent, webRoot } from "./editor-page";

const sample = "# Groceries\n\nBuy **oat milk** and ~~bread~~.\n";

test("the page tells native it is ready, with the hash of the bundle it loaded", async ({ page }) => {
  await openEditorPage(page);
  const bundleHash = readFileSync(join(webRoot, "bundle-hash.txt"), "utf8").trim();
  await expect.poll(() => sent(page)).toEqual([{ type: "ready", bundleHash }]);
});

test("openDocument shows the note with headings larger, marks dimmed and GFM strikethrough", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", epoch: 1, id: "Groceries.md", text: sample, profile: "github" });
  await expect(page.locator(".cm-content")).toHaveText("# GroceriesBuy **oat milk** and ~~bread~~.");

  const style = await page.evaluate(() => {
    const lines = [...document.querySelectorAll(".cm-line")];
    const heading = lines[0]?.querySelector("span:not(:first-child)") ?? lines[0]?.lastElementChild;
    const mark = [...(lines[0]?.querySelectorAll("span") ?? [])].find((s) => s.textContent === "#");
    const struck = [...(lines[2]?.querySelectorAll("span") ?? [])].find((s) => s.textContent === "bread");
    const body = lines[2];
    if (!heading || !mark || !struck || !body) throw new Error("expected heading, mark, strikethrough and body elements");
    const css = (e: Element) => getComputedStyle(e);
    return {
      headingLarger: parseFloat(css(heading).fontSize) > parseFloat(css(body).fontSize),
      markDimmed: css(mark).color !== css(body).color,
      struck: css(struck).textDecorationLine,
    };
  });
  expect(style).toEqual({ headingLarger: true, markDimmed: true, struck: "line-through" });
});

test("text follows the light and dark appearance", async ({ page }) => {
  const luminance = async () =>
    page.evaluate(() => {
      const line = document.querySelector(".cm-line");
      if (!line) throw new Error("no editor line");
      const [r = 0, g = 0, b = 0] = (getComputedStyle(line).color.match(/[\d.]+/g) ?? []).map(Number);
      return Math.round((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255);
    });
  await page.emulateMedia({ colorScheme: "light" });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", epoch: 1, id: "Groceries.md", text: sample, profile: "github" });
  expect(await luminance()).toBe(0);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await luminance()).toBe(1);
});

test("openDocument puts the caret at the selection it carries and scrolls it into view", async ({ page }) => {
  await openEditorPage(page);
  const lines = Array.from({ length: 400 }, (_, i) => `line ${i + 1}`).join("\n");
  const at = lines.indexOf("line 300");
  await receive(page, { type: "openDocument", epoch: 1, id: "Long.md", text: lines, profile: "github", selection: { anchor: at, head: at + 4 } });
  await expect(page.locator(".cm-line", { hasText: /^line 300$/ })).toBeInViewport();
  await page.locator(".cm-content").focus();
  await page.keyboard.type("row");
  await expect(page.locator(".cm-line", { hasText: /^row 300$/ })).toBeVisible();
});

test("a read-only note shows its reason as a banner and refuses typing", async ({ page }) => {
  await openEditorPage(page);
  const reason = "Margin can only edit UTF-8 and UTF-16 files, so this one is open read-only.";
  await receive(page, { type: "openDocument", epoch: 1, id: "Latin1.md", text: "caf\uFFFD\n", profile: "github", readOnly: reason });
  await expect(page.getByRole("status")).toHaveText(reason);
  await page.locator(".cm-content").click();
  await page.keyboard.type("xyz");
  await expect(page.locator(".cm-content")).toHaveText("caf\uFFFD");
  await receive(page, { type: "openDocument", epoch: 1, id: "Plain.md", text: "plain\n", profile: "github" });
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("until a note opens, the editor refuses typing and says how to create a note", async ({ page }) => {
  await openEditorPage(page);
  const hint = page.locator(".cm-placeholder");
  await expect(hint).toHaveText("Type a title in the search field and press Enter to create a note.");
  await page.locator(".cm-content").click();
  await page.keyboard.type("lost");
  await page.keyboard.press("Enter");
  await expect(hint).toHaveCount(1);
  await receive(page, { type: "openDocument", epoch: 1, id: "Fresh.md", text: "", profile: "all" });
  await expect(hint).toHaveText("Start writing, or type / to insert a block");
  await page.locator(".cm-content").click();
  await page.keyboard.type("kept");
  await expect(page.locator(".cm-content")).toHaveText("kept");
  await expect(hint).toHaveCount(0);
});

test("closeDocument for the open note returns the editor to the hint, and one for another note does nothing", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", epoch: 1, id: "Gone.md", text: "gone\n", profile: "all" });
  await receive(page, { type: "closeDocument", id: "Other.md" });
  await expect(page.locator(".cm-content")).toHaveText("gone");
  await receive(page, { type: "closeDocument", id: "Gone.md" });
  const hint = page.locator(".cm-placeholder");
  await expect(hint).toHaveText("Type a title in the search field and press Enter to create a note.");
  await page.locator(".cm-content").click();
  await page.keyboard.type("lost");
  await expect(hint).toHaveCount(1);
});

test("closeDocument answers with the text typed since the last save, so a folder switch can write it", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", epoch: 4, id: "Draft.md", text: "draft\n", profile: "all" });
  expect(await receive(page, { type: "closeDocument", id: "Draft.md" })).toBeNull();
  await receive(page, { type: "openDocument", epoch: 5, id: "Draft.md", text: "draft\n", profile: "all" });
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.type("more");
  const reply = (await receive(page, { type: "closeDocument", id: "Draft.md" })) as { id: string; epoch: number; text: string } | null;
  expect(reply && { id: reply.id, epoch: reply.epoch, text: reply.text }).toEqual({ id: "Draft.md", epoch: 5, text: "draft\nmore" });
  await expect(page.locator(".cm-placeholder")).toHaveCount(1);
});

// M10-P2-2: text typed between native's last flush and the next note's arrival was replaced with the next note and never written.
test("openDocument answers with the text typed in the note before since its last save, and with nothing when there is none", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", epoch: 6, id: "Draft.md", text: "draft\n", profile: "all" });
  expect(await receive(page, { type: "openDocument", epoch: 7, id: "Next.md", text: "next\n", profile: "all" })).toBeNull();
  await receive(page, { type: "openDocument", epoch: 8, id: "Draft.md", text: "draft\n", profile: "all" });
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.type("late");
  const reply = (await receive(page, { type: "openDocument", epoch: 9, id: "Next.md", text: "next\n", profile: "all" })) as { id: string; epoch: number; text: string } | null;
  expect(reply && { id: reply.id, epoch: reply.epoch, text: reply.text }).toEqual({ id: "Draft.md", epoch: 8, text: "draft\nlate" });
  await expect(page.locator(".cm-content")).toHaveText("next");
});

test("spell check, autocorrect and sentence capitalization are on in the editor", async ({ page }) => {
  await openEditorPage(page);
  const content = page.locator(".cm-content");
  await expect(content).toHaveAttribute("spellcheck", "true");
  await expect(content).toHaveAttribute("autocorrect", "on");
  await expect(content).toHaveAttribute("autocapitalize", "sentences");
});

test("a note opened from a search highlights its terms and puts the cursor on the first", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Groceries.md", epoch: 1, text: "# Groceries\n\n- oat milk\n- Oats, rolled\n", profile: "github", highlightTerms: ["oat"] });
  await expect(page.locator(".cm-search-term")).toHaveText(["oat", "Oat"]);
  await receive(page, { type: "runCommand", name: "focus" });
  await page.keyboard.type("X");
  await expect.poll(async () => (await sent(page)).filter((m) => (m as { type: string }).type === "save"), { timeout: 2000 }).toEqual([
    { type: "save", id: "Groceries.md", epoch: 1, version: 1, text: "# Groceries\n\n- Xoat milk\n- Oats, rolled\n" },
  ]);
});

test("runCommand focus puts the caret in the editor", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "one\n", profile: "github" });
  await receive(page, { type: "runCommand", name: "focus" });
  expect(await page.evaluate(() => document.activeElement?.classList.contains("cm-content"))).toBe(true);
});

/** Whether the editor paints `mark` in ==mark== with a highlight surface. */
function highlighted(page: import("@playwright/test").Page): Promise<boolean> {
  return page.evaluate(() =>
    [...document.querySelectorAll(".cm-line span")].some((span) => span.textContent === "mark" && getComputedStyle(span).backgroundColor !== "rgba(0, 0, 0, 0)"),
  );
}

test("the editor highlights by the note's flavor: when it opens and when the front matter changes", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "---\nflavor: github\n---\n==mark==\n", profile: "all" });
  await page.waitForTimeout(100);
  expect(await highlighted(page), "GitHub has no ==highlight==").toBe(false);
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.press("Alt+Shift+ArrowLeft");
  await page.keyboard.type("obsidian");
  await expect.poll(() => highlighted(page), { message: "Obsidian has ==highlight==", timeout: 2000 }).toBe(true);
});
