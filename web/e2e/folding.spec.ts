import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, scrollToEnd } from "./editor-page";

// M16.6: a heading's section folds from its toggle in the margin or a command, and the fold is kept
// when the user switches notes and comes back.

const note = ["# Plan", "first line", "second line", "## Detail", "deep line", "# Next", "next line"].join("\n");
const other = "# Other\n\nother text\n";

// Hidden syntax is on, as it is by default, so a heading shows its marks only on the caret's line.
const hiding = { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: true };

async function open(page: Page, id: string, text: string, caret = 0): Promise<void> {
  await receive(page, { type: "openDocument", id, epoch: 1, text, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

const lines = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll(".cm-line")].map((line) => (line.textContent ?? "").replace(/…/g, "").trim()));

test("⌥⌘[ folds the caret's section, nested headings with it, and ⌥⌘] opens it again", async ({ page }) => {
  await openEditorPage(page);
  await open(page, "Plan.md", note, 2);
  await page.keyboard.press("Meta+Alt+BracketLeft");
  await expect(page.locator(".cm-foldPlaceholder")).toHaveCount(1);
  expect(await lines(page)).toEqual(["# Plan", "# Next", "next line"]);
  expect(await page.locator(".cm-fold-toggle").evaluateAll((all) => all.map((button) => button.getAttribute("aria-expanded")))).toEqual(["false", "true"]);
  await page.keyboard.press("Meta+Alt+BracketRight");
  await expect(page.locator(".cm-foldPlaceholder")).toHaveCount(0);
  expect(await page.locator(".cm-fold-toggle").evaluateAll((all) => all.map((button) => button.getAttribute("aria-expanded")))).toEqual(["true", "true", "true"]);
  expect(await lines(page)).toEqual(["# Plan", "first line", "second line", "## Detail", "deep line", "# Next", "next line"]);
});

test("a heading's toggle in the margin folds and unfolds its section, and leaves the caret where it was", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: hiding });
  await open(page, "Plan.md", `${note}\n# End`, 3);
  const toggles = page.locator(".cm-fold-toggle");
  // # End has nothing under it, so it has no toggle.
  await expect(toggles).toHaveCount(3);
  expect(await toggles.evaluateAll((all) => all.map((button) => button.getAttribute("aria-label")))).toEqual(["Fold section", "Fold section", "Fold section"]);
  expect(await toggles.evaluateAll((all) => all.map((button) => [button.textContent, getComputedStyle(button, "::before").content]))).toEqual([["", '"›"'], ["", '"›"'], ["", '"›"']]);
  await page.mouse.move(0, 0);
  expect(await toggles.evaluateAll((all) => all.map((button) => getComputedStyle(button).opacity))).toEqual(["0", "0", "0"]);
  await page.locator(".cm-line").filter({ hasText: /^Detail$/ }).hover();
  expect(await toggles.evaluateAll((all) => all.map((button) => getComputedStyle(button).opacity))).toEqual(["0", "1", "0"]);
  await toggles.nth(2).click();
  await page.keyboard.type("X");
  expect(await lines(page)).toEqual(["# PXlan", "first line", "second line", "Detail", "deep line", "Next", "End"]);
  const folded = page.locator(".cm-fold-toggle[aria-expanded=false]");
  await expect(folded).toHaveCount(1);
  expect(await folded.getAttribute("aria-label")).toBe("Unfold section");
  await page.mouse.move(0, 0);
  expect(await folded.evaluate((button) => getComputedStyle(button).opacity)).toBe("1");
  await folded.click();
  expect(await lines(page)).toEqual(["# PXlan", "first line", "second line", "Detail", "deep line", "Next", "next line", "End"]);
});

test("Unfold all sections opens every fold in the note", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: hiding });
  await open(page, "Plan.md", note);
  const toggles = page.locator(".cm-fold-toggle");
  // The last section runs to the end of the note.
  await toggles.nth(2).click();
  expect(await toggles.evaluateAll((all) => all.map((button) => button.getAttribute("aria-expanded")))).toEqual(["true", "true", "false"]);
  await toggles.nth(1).click();
  expect(await lines(page)).toEqual(["# Plan", "first line", "second line", "Detail", "Next"]);
  await receive(page, { type: "runCommand", name: "editor.unfoldAll" });
  expect(await lines(page)).toEqual(["# Plan", "first line", "second line", "Detail", "deep line", "Next", "next line"]);
});

test("a heading typed into the note gets its toggle", async ({ page }) => {
  await openEditorPage(page);
  await open(page, "Plan.md", note, note.length);
  await expect(page.locator(".cm-fold-toggle")).toHaveCount(3);
  await page.keyboard.type("\n## Added\nbody");
  await expect(page.locator(".cm-fold-toggle")).toHaveCount(4);
});

test("where a heading's marks fill the margin, only an H1 keeps its toggle", async ({ page }) => {
  await openEditorPage(page);
  const shown = () => page.locator(".cm-fold-toggle").evaluateAll((all) => all.map((button) => getComputedStyle(button).display !== "none"));
  // Source mode: every heading shows its marks.
  await open(page, "Plan.md", note);
  expect(await shown()).toEqual([true, false, true]);
  // Hidden syntax: only the caret's line shows them.
  await receive(page, { type: "setSettings", settings: hiding });
  await open(page, "Plan.md", note, note.indexOf("## Detail") + 4);
  expect(await shown()).toEqual([true, false, true]);
  await page.keyboard.press("ArrowUp");
  expect(await shown()).toEqual([true, true, true]);
});

test("⌥⌘[ from inside a section folds the heading's section, not the paragraph, and puts the caret on the heading", async ({ page }) => {
  const prose = ["# Plan", "intro", "## Detail", "first half", "second half", "# Next", "next line"].join("\n");
  await openEditorPage(page);
  for (const words of ["first half", "second half"]) {
    await open(page, "Prose.md", prose, prose.indexOf(words) + 3);
    await page.keyboard.press("Meta+Alt+BracketLeft");
    expect(await lines(page)).toEqual(["# Plan", "intro", "## Detail", "# Next", "next line"]);
    await page.keyboard.type("X");
    expect(await lines(page)).toEqual(["# Plan", "intro", "## DetailX", "# Next", "next line"]);
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Meta+Alt+BracketRight");
    expect(await lines(page)).toEqual(["# Plan", "intro", "## Detail", "first half", "second half", "# Next", "next line"]);
  }
});

test("a click on a folded section's … opens it", async ({ page }) => {
  await openEditorPage(page);
  await open(page, "Plan.md", note, 2);
  await page.keyboard.press("Meta+Alt+BracketLeft");
  await page.locator(".cm-foldPlaceholder").click();
  expect(await lines(page)).toEqual(["# Plan", "first line", "second line", "## Detail", "deep line", "# Next", "next line"]);
});

test("a line that becomes a heading without changing length gets its toggle", async ({ page }) => {
  await openEditorPage(page);
  const text = "# Plan\nintro\nx first\nbody\n# Next\nnext line";
  await open(page, "Plan.md", text, text.indexOf("x first"));
  await expect(page.locator(".cm-fold-toggle")).toHaveCount(2);
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.type("#");
  expect(await lines(page)).toEqual(["# Plan", "intro", "# first", "body", "# Next", "next line"]);
  await expect(page.locator(".cm-fold-toggle")).toHaveCount(3);
});

test("a Setext heading folds like an ATX one, and ⌥⌘[ on a heading with nothing under it folds nothing", async ({ page }) => {
  const text = ["# Top", "intro", "", "Title", "=====", "under title", "# Empty", "# Next", "next line"].join("\n");
  await openEditorPage(page);
  await open(page, "Setext.md", text, text.indexOf("under title"));
  await expect(page.locator(".cm-fold-toggle")).toHaveCount(3);
  await page.keyboard.press("Meta+Alt+BracketLeft");
  expect(await lines(page)).toEqual(["# Top", "intro", "", "Title", "# Empty", "# Next", "next line"]);
  await page.keyboard.press("Meta+Alt+BracketRight");
  await open(page, "Setext.md", text, text.indexOf("# Empty") + 3);
  await page.keyboard.press("Meta+Alt+BracketLeft");
  expect(await lines(page)).toEqual(["# Top", "intro", "", "Title", "=====", "under title", "# Empty", "# Next", "next line"]);
});

test("a heading scrolled into view gets its toggle", async ({ page }) => {
  const body = (from: number) => Array.from({ length: 200 }, (_, at) => `line ${from + at}`).join("\n");
  await openEditorPage(page);
  await open(page, "Long.md", `# Top\n${body(0)}\n# Mid\nmid text\n${body(200)}\n# Far\nfar text`);
  await expect(page.locator(".cm-line", { hasText: /^# Mid$/ })).toHaveCount(0);
  // At the end the whole note has been parsed, so going back to the middle changes only the viewport.
  await scrollToEnd(page, "far text");
  await expect(page.locator(".cm-line", { hasText: /^# Far$/ }).locator(".cm-fold-toggle")).toHaveCount(1);
  await expect(async () => {
    await page.locator(".cm-scroller").evaluate((node) => {
      node.scrollTop = node.scrollHeight / 2 - node.clientHeight / 2;
    });
    await page.locator(".cm-line", { hasText: /^mid text$/ }).waitFor({ timeout: 500 });
  }).toPass({ timeout: 15000 });
  await expect(page.locator(".cm-line", { hasText: /^# Mid$/ }).locator(".cm-fold-toggle")).toHaveCount(1);
});

test("a fold is kept when the user opens another note and comes back", async ({ page }) => {
  await openEditorPage(page);
  await open(page, "Plan.md", note, 2);
  await page.keyboard.press("Meta+Alt+BracketLeft");
  expect(await lines(page)).toEqual(["# Plan", "# Next", "next line"]);
  await open(page, "Other.md", other);
  expect(await lines(page)).toEqual(["# Other", "", "other text", ""]);
  await open(page, "Plan.md", note, 2);
  expect(await lines(page)).toEqual(["# Plan", "# Next", "next line"]);
});
