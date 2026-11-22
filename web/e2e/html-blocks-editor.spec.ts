import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M38.3: an HTML block's frame in the editor, under its block in both modes, live, and with the
// block's lines hidden away from the caret when hidden syntax is on.

const block = '```{=html}\n<p id="out">waiting</p><button id="count">Count</button> <span id="n">0</span>\n<script>document.getElementById("out").textContent = String(6 * 7); const n = document.getElementById("n"); document.getElementById("count").onclick = () => (n.textContent = String(Number(n.textContent) + 1));</script>\n```';
const note = `Intro line.\n\n${block}\n\nAfter line.\n`;
const settings = (hideSyntax: boolean) => ({ profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax });

async function open(page: Page, hide: boolean): Promise<void> {
  await page.setViewportSize({ width: 900, height: 700 });
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: settings(hide) });
  const caret = note.indexOf("After line.");
  await receive(page, { type: "openDocument", id: "Cards.md", epoch: 1, text: note, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-line").first().waitFor();
}

const lines = (page: Page) => page.locator(".cm-line").allTextContents();
const frame = (page: Page) => page.frameLocator(".cm-editor iframe.html-frame:not(.behind)");

test("with hidden syntax off the frame draws under the block's source, and its script runs", async ({ page }) => {
  await open(page, false);
  await expect(frame(page).locator("#out")).toHaveText("42");
  expect(await lines(page)).toContain("```{=html}");
  const below = await page.evaluate(() => {
    const frameTop = document.querySelector(".cm-editor iframe.html-frame")?.getBoundingClientRect().top ?? -1;
    const fence = [...document.querySelectorAll(".cm-line")].filter((line) => line.textContent === "```").at(-1)?.getBoundingClientRect().bottom ?? Number.POSITIVE_INFINITY;
    return frameTop >= fence;
  });
  expect(below).toBe(true);
});

test("with hidden syntax on the block's lines hide while the caret is outside, and Edit HTML shows them with the caret on the block's first line", async ({ page }) => {
  await open(page, true);
  await expect(frame(page).locator("#out")).toHaveText("42");
  expect(await lines(page)).toEqual(["Intro line.", "", "", "After line.", ""]);
  await page.locator(".cm-editor .cm-html-edit").click();
  await expect.poll(() => lines(page)).toContain("```{=html}");
  const caretLine = await page.evaluate(() => {
    const selection = getSelection();
    const node = selection?.anchorNode;
    const element = node instanceof Element ? node : node?.parentElement;
    return element?.closest(".cm-line")?.textContent ?? "";
  });
  expect(caretLine.startsWith('<p id="out">')).toBe(true);
  await expect(frame(page).locator("#out")).toHaveText("42");
});

test("the frame stays live while the note is typed in above it, and the note keeps its text", async ({ page }) => {
  await open(page, false);
  await expect(frame(page).locator("#out")).toHaveText("42");
  await frame(page).locator("#count").click();
  await frame(page).locator("#count").click();
  await expect(frame(page).locator("#n")).toHaveText("2");
  await page.locator(".cm-line", { hasText: "Intro line." }).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" More.");
  await page.waitForTimeout(600);
  await expect(frame(page).locator("#n")).toHaveText("2");
  expect((await lines(page)).join("\n")).toContain("Intro line. More.");
  expect((await lines(page)).join("\n")).toContain('<p id="out">waiting</p>');
});

test("Insert HTML Block in the palette puts a fence on a line of its own with the caret inside (M38.5)", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Cards.md", epoch: 1, text: "Intro.\n", profile: "all", selection: { anchor: 6, head: 6 } });
  await page.locator(".cm-line").first().waitFor();
  await receive(page, { type: "runCommand", name: "focus" });
  await receive(page, { type: "runCommand", name: "editor.insertHTMLBlock" });
  await page.keyboard.type("<b>Bold</b>");
  await expect.poll(() => lines(page)).toEqual(["Intro.", "", "```{=html}", "<b>Bold</b>", "```", ""]);
});

async function openNote(page: Page, text: string, hide: boolean): Promise<void> {
  await page.setViewportSize({ width: 900, height: 700 });
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: settings(hide) });
  await receive(page, { type: "openDocument", id: "Cards.md", epoch: 1, text, profile: "all", selection: { anchor: 0, head: 0 } });
  await page.locator(".cm-line").first().waitFor();
}

test("the editor takes a block as the preview does: {=html} alone and as written (M38.F2)", async ({ page }) => {
  await openNote(page, "Intro.\n\n```{=HTML}\n<p>upper</p>\n```\n\n```{=html} more\n<p>more</p>\n```\n", false);
  await page.waitForTimeout(400);
  await expect(page.locator(".cm-editor iframe.html-frame")).toHaveCount(0);
});

test("a block in a quote or a list draws without the quote's marks or the list's indent (M38.F2)", async ({ page }) => {
  await openNote(page, "> ```{=html}\n> <p id=\"out\">quoted</p>\n> ```\n\n- item\n\n  ```{=html}\n  <p id=\"out\">listed</p>\n  ```\n", false);
  const frames = page.frameLocator(".cm-editor iframe.html-frame:not(.behind)");
  await expect(frames.first().locator("#out")).toHaveText("quoted");
  await expect(frames.last().locator("#out")).toHaveText("listed");
  const bodies = await page.locator(".cm-editor iframe.html-frame:not(.behind)").evaluateAll((nodes) => nodes.length);
  expect(bodies).toBe(2);
  expect(await frames.first().locator("body").evaluate((body) => (body.textContent ?? "").trim())).toBe("quoted");
});

test("a block whose fence never closes keeps the rest of the note's lines with hidden syntax on (M38.F2)", async ({ page }) => {
  await openNote(page, "Intro.\n\n```{=html}\n<p>open</p>\n\nAfter line.\n", true);
  await page.waitForTimeout(400);
  expect(await lines(page)).toContain("After line.");
});
