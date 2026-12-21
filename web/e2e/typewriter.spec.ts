import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M17.2: typewriter scrolling keeps the caret's line at the middle of the editor.

const id = "Draft.md";
const base = { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: false };
const linePitch = 24;

const setTypewriter = (page: Page, typewriter: boolean) => receive(page, { type: "setSettings", settings: { ...base, typewriter } });

async function open(page: Page, typewriter: boolean, text = ""): Promise<void> {
  await page.setViewportSize({ width: 620, height: 520 });
  await openEditorPage(page);
  await setTypewriter(page, typewriter);
  await receive(page, { type: "openDocument", id, epoch: 1, text, profile: "all" });
  await page.locator(".cm-content").focus();
}

/** The caret's top edge and the editor's middle, in page pixels. */
async function caret(page: Page): Promise<{ top: number; middle: number }> {
  // The caret is drawn in the measure after an edit, so wait a frame for it.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  return page.evaluate(() => {
    const cursor = document.querySelector(".cm-cursor-primary")?.getBoundingClientRect();
    const scroller = document.querySelector(".cm-scroller")?.getBoundingClientRect();
    if (!cursor || !scroller) throw new Error("no caret or no scroller on the page");
    return { top: cursor.top, middle: scroller.top + scroller.height / 2 };
  });
}

/** Types `count` lines and gives the caret's top after each. */
async function typeLines(page: Page, count: number): Promise<number[]> {
  const tops: number[] = [];
  for (let line = 1; line <= count; line += 1) {
    await page.keyboard.type(`line ${line}`);
    await page.keyboard.press("Enter");
    tops.push((await caret(page)).top);
  }
  return tops;
}

test("the caret's line stays put through 40 typed lines, at the editor's middle", async ({ page }) => {
  await open(page, true);
  const tops = await typeLines(page, 40);
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(linePitch);
  const { top, middle } = await caret(page);
  expect(Math.abs(top + linePitch / 2 - middle)).toBeLessThan(linePitch);
});

test("without typewriter scrolling the caret walks down the editor as lines are typed", async ({ page }) => {
  await open(page, false);
  const tops = await typeLines(page, 12);
  expect(Math.round(((tops[11] ?? 0) - (tops[0] ?? 0)) / linePitch)).toBe(11);
});

test("arrow keys keep the caret's line at the middle, and a click leaves the text where it is", async ({ page }) => {
  const text = Array.from({ length: 80 }, (_, i) => `paragraph ${i + 1}`).join("\n");
  await open(page, true, text);
  for (let step = 0; step < 30; step += 1) await page.keyboard.press("ArrowDown");
  const moved = await caret(page);
  expect(Math.abs(moved.top + linePitch / 2 - moved.middle)).toBeLessThan(linePitch);
  // A click three lines up moves the caret and nothing else, or the text would slide under the pointer.
  const scrollTop = () => page.evaluate(() => document.querySelector(".cm-scroller")?.scrollTop ?? -1);
  const before = await scrollTop();
  await page.mouse.click(200, moved.top - 3 * linePitch + 6);
  const clicked = await caret(page);
  expect(await scrollTop()).toBe(before);
  expect(Math.round((moved.top - clicked.top) / linePitch)).toBe(3);
});

test("turning it on centres the caret at once, and turning it off takes the extra space away", async ({ page }) => {
  const text = Array.from({ length: 80 }, (_, i) => `paragraph ${i + 1}`).join("\n");
  await open(page, false, text);
  const padding = () => page.evaluate(() => getComputedStyle(document.querySelector(".cm-content") as Element).paddingTop);
  expect(await padding()).toBe("28px");
  // From line 21, near the editor's lower edge. From line 1 the new space above the note would
  // put the caret at the middle with no scroll at all.
  for (let step = 0; step < 20; step += 1) await page.keyboard.press("ArrowDown");
  const start = await caret(page);
  expect(start.top - start.middle).toBeGreaterThan(4 * linePitch);
  await setTypewriter(page, true);
  const centred = await caret(page);
  expect(Math.abs(centred.top + linePitch / 2 - centred.middle)).toBeLessThan(linePitch);
  // The open note keeps centring from here on, and not only at the moment it turned on.
  for (let step = 0; step < 6; step += 1) await page.keyboard.press("ArrowDown");
  const after = await caret(page);
  expect(Math.abs(after.top + linePitch / 2 - after.middle)).toBeLessThan(linePitch);
  await setTypewriter(page, false);
  expect(await padding()).toBe("28px");
});

test("at the start of a wrapped row the caret's own row is the one at the middle", async ({ page }) => {
  const long = Array.from({ length: 60 }, (_, i) => `word${i + 1}`).join(" ");
  const text = [...Array.from({ length: 30 }, (_, i) => `paragraph ${i + 1}`), long, ...Array.from({ length: 30 }, (_, i) => `closing ${i + 1}`)].join("\n");
  await open(page, true, text);
  // 30 lines down is the long paragraph's first row, and one more is its second.
  for (let step = 0; step < 31; step += 1) await page.keyboard.press("ArrowDown");
  const second = await caret(page);
  await page.keyboard.press("Home");
  const home = await caret(page);
  expect(Math.round(home.top - second.top)).toBe(0);
  expect(Math.abs(home.top + linePitch / 2 - home.middle)).toBeLessThan(linePitch / 2);
});

// M17.F4, the critic's M17-P2-1: the note's extra space below makes the editor scroll further than the preview can follow.
test("in split mode the caret's line stays at the middle and the preview never scrolls back", async ({ page }) => {
  await open(page, true);
  await receive(page, { type: "setMode", mode: "split" });
  await page.locator(".cm-content").focus();
  const previewTop = () => page.evaluate(() => document.querySelector(".preview")?.scrollTop ?? -1);
  const tops: number[] = [];
  const preview: number[] = [];
  for (let line = 1; line <= 40; line += 1) {
    await page.keyboard.type(`line ${line}`);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    tops.push((await caret(page)).top);
    preview.push(await previewTop());
  }
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(linePitch);
  expect(preview.every((top, i) => i === 0 || top >= (preview[i - 1] ?? 0))).toBe(true);
  // 40 paragraphs are taller than the pane, so the preview did scroll.
  expect(preview[39]).toBeGreaterThan(0);
});

test("a note kept from before typewriter scrolling came on centres when it is reopened", async ({ page }) => {
  const text = Array.from({ length: 80 }, (_, i) => `paragraph ${i + 1}`).join("\n");
  await open(page, false, text);
  await receive(page, { type: "openDocument", id: "Other.md", epoch: 2, text: "other", profile: "all" });
  await setTypewriter(page, true);
  await receive(page, { type: "openDocument", id, epoch: 3, text, profile: "all" });
  await page.locator(".cm-content").focus();
  for (let step = 0; step < 30; step += 1) await page.keyboard.press("ArrowDown");
  const moved = await caret(page);
  expect(Math.abs(moved.top + linePitch / 2 - moved.middle)).toBeLessThan(linePitch);
});
