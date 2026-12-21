import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M17.3: line height and paragraph spacing settings, for the editor and the preview.

const id = "Plan.md";
// By 0-based line: 0 to 2 one paragraph, 4 to 8 a fence with a blank line at 6, 10 a heading, 13 to 15
// a table, 17 and 18 a quote, 20 and 21 a list, 25 to 27 indented code with a blank line at 26. Lines
// 3, 9, 12, 16, 19, 22, 24 and 28 are the blank lines between blocks.
const text = [
  "First paragraph.",
  "Second paragraph.",
  "Third paragraph.",
  "",
  "```sh",
  "make check",
  "",
  "make install",
  "```",
  "",
  "# Heading",
  "After the heading.",
  "",
  "| a | b |",
  "| - | - |",
  "| 1 | 2 |",
  "",
  "> quote one",
  "> quote two",
  "",
  "- item one",
  "- item two",
  "",
  "After the list.",
  "",
  "    indented one",
  "",
  "    indented two",
  "",
  "End.",
].join("\n");
const base = { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: false };

const setSpacing = (page: Page, lineHeight: number, paragraphSpacing: number) => receive(page, { type: "setSettings", settings: { ...base, lineHeight, paragraphSpacing } });

async function open(page: Page): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: base });
  await receive(page, { type: "openDocument", id, epoch: 1, text, profile: "all" });
  await receive(page, { type: "setMode", mode: "split" });
  // The first three lines are one paragraph in the preview, the one the tests measure.
  await expect(page.locator(".preview p").first()).toBeVisible();
}

/** The distance in pixels from one editor line's top to the next, for the 0-based lines `from` and `from + 1`. */
const pitch = (page: Page, from: number) =>
  page.locator(".cm-line").evaluateAll((lines, at) => {
    const a = lines[at]?.getBoundingClientRect();
    const b = lines[at + 1]?.getBoundingClientRect();
    if (!a || !b) throw new Error(`no editor line ${at} or ${at + 1}`);
    return Math.round((b.top - a.top) * 100) / 100;
  }, from);

/** The preview's first paragraph: its line height and the space under it, as the browser computed them. */
const paragraph = (page: Page) =>
  page.locator(".preview p").first().evaluate((p) => {
    const style = getComputedStyle(p);
    return [style.lineHeight, style.marginBottom];
  });

test("the defaults are a 1.6 line height in the editor, 1.55 in the preview, and no extra space", async ({ page }) => {
  await open(page);
  expect([await pitch(page, 0), await pitch(page, 1)]).toEqual([24, 24]);
  expect(await paragraph(page)).toEqual(["23.25px", "12.75px"]);
});

test("before any settings arrive the page is at the defaults", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id, epoch: 1, text, profile: "all" });
  await receive(page, { type: "setMode", mode: "split" });
  await expect(page.locator(".preview p").first()).toBeVisible();
  expect([await pitch(page, 0), await pitch(page, 1), await pitch(page, 3)]).toEqual([24, 24, 24]);
  expect(await paragraph(page)).toEqual(["23.25px", "12.75px"]);
});

test("line height changes the pitch of body lines in the editor and the preview", async ({ page }) => {
  await open(page);
  await setSpacing(page, 2, 0);
  expect([await pitch(page, 0), await pitch(page, 1)]).toEqual([30, 30]);
  expect(await paragraph(page)).toEqual(["29.25px", "12.75px"]);
  await setSpacing(page, 1.2, 0);
  expect(await pitch(page, 0)).toBe(18);
  expect(await paragraph(page)).toEqual(["17.25px", "12.75px"]);
});

test("paragraph spacing adds space under the blank line between blocks, and none inside a block", async ({ page }) => {
  await open(page);
  const pitches = async (lines: readonly number[]) => {
    const found: number[] = [];
    for (const line of lines) found.push(await pitch(page, line));
    return found;
  };
  // From each of these lines to the next is inside one block: the paragraph, the fence and its
  // blank line, the heading, the table, the quote, the list and the indented code.
  const inside = [0, 1, 5, 6, 10, 13, 14, 17, 20, 25, 26];
  const blanks = [3, 9, 12, 16, 19, 22, 24, 28];
  const within = await pitches(inside);
  expect([within[0], within[1]]).toEqual([24, 24]);
  // A code line is 15 px at 0.9 em and a 1.6 line height, 21.6 px, which WebKit lays out at 21.59.
  expect(within[2]).toBeCloseTo(21.6, 1);
  expect(await pitches(blanks)).toEqual([24, 24, 24, 24, 24, 24, 24, 24]);
  await setSpacing(page, 1.6, 0.5);
  expect(await pitches(inside)).toEqual(within);
  // Half a body text size, 7.5 px, under each blank line.
  expect(await pitches(blanks)).toEqual([31.5, 31.5, 31.5, 31.5, 31.5, 31.5, 31.5, 31.5]);
  expect(await paragraph(page)).toEqual(["23.25px", "20.25px"]);
  await setSpacing(page, 1.6, 0);
  expect(await pitches(blanks)).toEqual([24, 24, 24, 24, 24, 24, 24, 24]);
  expect(await paragraph(page)).toEqual(["23.25px", "12.75px"]);
});
