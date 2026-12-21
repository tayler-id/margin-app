import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "Editor typography", marks hidden (U15): what draws in place of a mark.
const words = "several more words so that this item has to wrap onto a second row at this width";
const text = [
  "First line",
  "",
  "- Bullet one",
  "* Bullet two",
  "1. Numbered",
  "",
  "- [ ] Open task",
  "- [x] Done task",
  "",
  "> Quoted line",
  "",
  "---",
  "",
  "See [[Note]] and [[Other|the alias]] here",
  "",
  `- Long item with ${words}`,
  "",
  "Last line",
].join("\n");

const settings = { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: true };

async function open(page: Page, readOnly = false): Promise<void> {
  await page.setViewportSize({ width: 640, height: 900 });
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings });
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all", ...(readOnly ? { readOnly: "Locked in Finder" } : {}) });
  await page.locator(".cm-line").first().waitFor();
}

const lineWith = (page: Page, words: string) => page.locator(".cm-line", { hasText: words }).first();

const token = (page: Page, name: string) =>
  page.evaluate((variable) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${variable})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, name);

/** The note's text, read through a copy of everything, since the page draws widgets over it. */
async function source(page: Page): Promise<string> {
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+a");
  const copied = await page.evaluate(() => {
    const data = new DataTransfer();
    const event = new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: data });
    if (!event.clipboardData) Object.defineProperty(event, "clipboardData", { value: data });
    document.querySelector(".cm-content")?.dispatchEvent(event);
    return data.getData("text/plain");
  });
  await page.keyboard.press("Meta+ArrowUp");
  return copied;
}

test("a bullet marker draws as a secondary dot, and the text stays", async ({ page }) => {
  await open(page);
  expect(await lineWith(page, "Bullet one").textContent()).toBe("• Bullet one");
  expect(await lineWith(page, "Bullet two").textContent()).toBe("• Bullet two");
  const dot = lineWith(page, "Bullet one").locator(".cm-bullet");
  expect(await dot.evaluate((node) => getComputedStyle(node).color)).toBe(await token(page, "--secondary-label"));
});

test("a number stays as typed, in the secondary color", async ({ page }) => {
  await open(page);
  expect(await lineWith(page, "Numbered").textContent()).toBe("1. Numbered");
  const number = lineWith(page, "Numbered").locator(".cm-list-number");
  expect(await number.textContent()).toBe("1.");
  // The highlighter's span sits inside the mark, and it is the one that draws the digits.
  expect(await number.evaluate((node) => getComputedStyle(node.querySelector("span") ?? node).color)).toBe(await token(page, "--secondary-label"));
});

test("a task draws one 14 px checkbox and no bullet", async ({ page }) => {
  await open(page);
  const line = lineWith(page, "Open task");
  expect(await line.textContent()).toBe(" Open task");
  const box = line.getByRole("checkbox");
  expect(await box.getAttribute("aria-checked")).toBe("false");
  expect(await box.boundingBox().then((rect) => [rect?.width, rect?.height])).toEqual([14, 14]);
  expect(await lineWith(page, "Done task").getByRole("checkbox").getAttribute("aria-checked")).toBe("true");
});

test("a click on a checkbox edits the one character, and one ⌘Z puts it back", async ({ page }) => {
  await open(page);
  await lineWith(page, "Open task").getByRole("checkbox").click();
  await expect(lineWith(page, "Open task").getByRole("checkbox")).toHaveAttribute("aria-checked", "true");
  expect(await source(page)).toContain("- [x] Open task");
  await page.keyboard.press("Meta+z");
  await expect(lineWith(page, "Open task").getByRole("checkbox")).toHaveAttribute("aria-checked", "false");
  expect(await source(page)).toBe(text);
});

test("⌘Z after typing then a checkbox click undoes the click alone", async ({ page }) => {
  await open(page);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("End");
  await page.keyboard.type(" typed");
  await lineWith(page, "Open task").getByRole("checkbox").click();
  await page.keyboard.press("Meta+z");
  await expect(lineWith(page, "Open task").getByRole("checkbox")).toHaveAttribute("aria-checked", "false");
  expect(await source(page)).toBe(text.replace("First line", "First line typed"));
});

test("two quick clicks on a checkbox are two undo steps", async ({ page }) => {
  await open(page);
  const line = lineWith(page, "Open task");
  const rect = await line.getByRole("checkbox").boundingBox();
  if (!rect) throw new Error("no checkbox");
  await page.mouse.click(rect.x + 7, rect.y + 7);
  await page.mouse.click(rect.x + 7, rect.y + 7);
  await expect(line.getByRole("checkbox")).toHaveAttribute("aria-checked", "false");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+z");
  await expect(line.getByRole("checkbox")).toHaveAttribute("aria-checked", "true");
});

test("a checkbox click leaves the caret where it was, so typing carries on there", async ({ page }) => {
  await open(page);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("End");
  await lineWith(page, "Open task").getByRole("checkbox").click();
  await page.keyboard.type("Z");
  expect(await lineWith(page, "First line").textContent()).toBe("First lineZ");
});

test("a checkbox still edits its own line after text above it changes", async ({ page }) => {
  await open(page);
  await page.locator(".cm-content").focus();
  await page.keyboard.type("Added words at the top. ");
  await lineWith(page, "Open task").getByRole("checkbox").click();
  await expect(lineWith(page, "Open task").getByRole("checkbox")).toHaveAttribute("aria-checked", "true");
  expect(await source(page)).toBe(`Added words at the top. ${text.replace("- [ ] Open task", "- [x] Open task")}`);
});

test("a click on the divider puts the caret on its line and shows the source", async ({ page }) => {
  await open(page);
  await page.locator(".cm-rule").click();
  await expect(page.locator(".cm-line", { hasText: /^---$/ })).toHaveCount(1, { timeout: 1500 });
  await expect(page.locator(".cm-rule")).toHaveCount(0);
});

test("a click on a checked box unchecks it and leaves the caret's line alone", async ({ page }) => {
  await open(page);
  await lineWith(page, "Done task").getByRole("checkbox").click();
  await expect(lineWith(page, "Done task").getByRole("checkbox")).toHaveAttribute("aria-checked", "false");
  expect(await lineWith(page, "Bullet one").textContent()).toBe("• Bullet one");
});

test("a read-only note's checkbox changes nothing", async ({ page }) => {
  await open(page, true);
  await lineWith(page, "Open task").getByRole("checkbox").click();
  await expect(lineWith(page, "Open task").getByRole("checkbox")).toHaveAttribute("aria-checked", "false");
  expect(await source(page)).toBe(text);
});

test("a checked task's text turns secondary, and an open task's stays the label color", async ({ page }) => {
  await open(page);
  const color = (words: string) => lineWith(page, words).evaluate((node) => getComputedStyle(node).color);
  expect(await color("Done task")).toBe(await token(page, "--secondary-label"));
  expect(await color("Open task")).toBe(await token(page, "--label"));
});

test("a quote's mark hides and its line draws a 2 px hairline bar", async ({ page }) => {
  await open(page);
  const line = lineWith(page, "Quoted line");
  expect(await line.textContent()).toBe("Quoted line");
  const bar = await line.evaluate((node) => getComputedStyle(node).boxShadow);
  expect(bar).toContain("2px 0px 0px 0px");
  expect(bar).toContain("inset");
});

test("a thematic break draws a 1 px hairline across the line", async ({ page }) => {
  await open(page);
  const rule = page.locator(".cm-rule");
  const read = await rule.evaluate((node) => {
    const line = node.closest(".cm-line");
    if (!line) throw new Error("no line");
    const box = node.getBoundingClientRect();
    const row = line.getBoundingClientRect();
    return { height: box.height, spare: row.width - box.width, text: line.textContent };
  });
  expect(read.height).toBe(1);
  expect(read.spare).toBeLessThanOrEqual(8);
  expect(read.text).toBe("");
});

test("a wikilink shows its name or its alias with no brackets", async ({ page }) => {
  await open(page);
  expect(await lineWith(page, "See").textContent()).toBe("See Note and the alias here");
});

test("the caret's line shows its source and no widget", async ({ page }) => {
  await open(page);
  await page.locator(".cm-content").focus();
  for (let at = 0; at < 2; at += 1) await page.keyboard.press("ArrowDown");
  const line = lineWith(page, "Bullet one");
  expect(await line.textContent()).toBe("- Bullet one");
  expect(await line.locator(".cm-bullet").count()).toBe(0);
  for (let at = 0; at < 4; at += 1) await page.keyboard.press("ArrowDown");
  const task = lineWith(page, "Open task");
  expect(await task.textContent()).toBe("- [ ] Open task");
  expect(await task.getByRole("checkbox").count()).toBe(0);
});

test("a click on a bullet line's text puts the caret where it was clicked", async ({ page }) => {
  await open(page);
  const rect = await lineWith(page, "Bullet two").evaluate((node) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let at = walker.nextNode(); at; at = walker.nextNode()) {
      const from = at.textContent?.indexOf("two") ?? -1;
      if (from < 0) continue;
      const range = document.createRange();
      range.setStart(at, from);
      range.setEnd(at, from + 1);
      const { left, top, height } = range.getBoundingClientRect();
      return { left, top, height };
    }
    throw new Error("no text");
  });
  await page.mouse.click(rect.left + 1, rect.top + rect.height / 2);
  await page.keyboard.type("Z");
  expect(await lineWith(page, "Ztwo").textContent()).toBe("* Bullet Ztwo");
});

test("a wrapped bullet line still starts under its text", async ({ page }) => {
  await open(page);
  const lefts = await lineWith(page, "Long item").evaluate((node, target) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let at = walker.nextNode(); at; at = walker.nextNode()) {
      const from = at.textContent?.indexOf(target) ?? -1;
      if (from < 0) continue;
      const range = document.createRange();
      range.setStart(at, from);
      range.setEnd(at, at.textContent?.length ?? 0);
      return [...range.getClientRects()].map(({ left }) => left);
    }
    throw new Error("no text");
  }, "Long item");
  expect(lefts.length).toBeGreaterThan(1);
  expect(lefts.at(-1)).toBeCloseTo(lefts[0] ?? 0, 1);
});

test("a copy of everything still gives the source", async ({ page }) => {
  await open(page);
  expect(await source(page)).toBe(text);
});
