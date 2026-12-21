import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// Every line names its own number, so a test reads which source line sits at the top of each pane.
// Blocks alternate: a heading, then a three-line paragraph, then a blank line.
const lines: string[] = [];
while (lines.length < 400) {
  const n = lines.length + 1;
  lines.push(`## Heading on line ${n}`, "", `Line ${n + 2} starts a paragraph`, `Line ${n + 3} continues it`, `Line ${n + 4} ends it`, "");
}
const note = lines.join("\n");

async function openSplit(page: Page): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Long.md", epoch: 1, text: note, profile: "all" });
  await receive(page, { type: "setMode", mode: "split" });
  await expect(page.locator("article.preview h2")).toHaveCount(67);
}

/** The 1-based source line named by the text at the top edge of a pane. */
function topLine(page: Page, pane: "editor" | "preview"): Promise<number> {
  return page.evaluate((which) => {
    const scroller = document.querySelector(which === "editor" ? ".cm-scroller" : "article.preview");
    if (!scroller) throw new Error(`no ${which} scroller`);
    const top = scroller.getBoundingClientRect().top;
    const candidates = which === "editor" ? scroller.querySelectorAll(".cm-line") : scroller.querySelectorAll("h2, p");
    for (const element of candidates) {
      if (element.getBoundingClientRect().bottom <= top + 1) continue;
      const match = /line (\d+)/i.exec(element.textContent ?? "");
      if (match) return Number(match[1]);
    }
    throw new Error(`nothing with a line number at the top of the ${which}`);
  }, pane);
}

function scrollTop(page: Page, selector: string): Promise<number> {
  return page.evaluate((s) => {
    const element = document.querySelector(s);
    if (!element) throw new Error(`no ${s}`);
    return element.scrollTop;
  }, selector);
}

// CodeMirror moves its own scroll position once it measures lines it had estimated, 2400 to 2464
// here with no preview at all, so the editor's settled line is checked rather than its offset.
test("scrolling the editor brings the preview to the same source line, and both then hold still", async ({ page }) => {
  await openSplit(page);
  await page.locator(".cm-scroller").evaluate((scroller) => scroller.scrollTo(0, 2400));
  await expect.poll(() => scrollTop(page, "article.preview")).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  const settled = [await scrollTop(page, ".cm-scroller"), await scrollTop(page, "article.preview")];
  const [editorLine, previewLine] = [await topLine(page, "editor"), await topLine(page, "preview")];
  expect(editorLine).toBeGreaterThan(50);
  expect(Math.abs(previewLine - editorLine)).toBeLessThanOrEqual(4);
  await page.waitForTimeout(300);
  expect([await scrollTop(page, ".cm-scroller"), await scrollTop(page, "article.preview")]).toEqual(settled);
});

test("scrolling the preview brings the editor to the same source line, and the editor's own correction does not scroll the preview back", async ({ page }) => {
  await openSplit(page);
  await page.locator("article.preview").evaluate((preview) => preview.scrollTo(0, 3000));
  await expect.poll(() => scrollTop(page, ".cm-scroller")).toBeGreaterThan(0);
  await page.waitForTimeout(200);
  const [previewLine, editorLine] = [await topLine(page, "preview"), await topLine(page, "editor")];
  expect(previewLine).toBeGreaterThan(50);
  expect(Math.abs(editorLine - previewLine)).toBeLessThanOrEqual(4);
  expect(await scrollTop(page, "article.preview")).toBe(3000);
});

// On 2026-12-03, with this Mac's load at 40, the test above read 3022 where it holds 3000. The
// editor's correction came more than 200 ms after the preview's scroll, and the sync took it for
// the user's. Here every frame is made to take 300 ms, so the editor's first scroll event, which
// already holds its correction, is always that late. A probe read `312 ms editor 5277` and then
// `618 ms preview 3022`.
test("on a Mac whose frames are slow, the editor's own correction still does not scroll the preview back", async ({ page }) => {
  await openSplit(page);
  await page.evaluate(() => {
    const state = window as unknown as { slowFrames: boolean };
    state.slowFrames = true;
    const burn = () => {
      const until = performance.now() + 300;
      while (performance.now() < until) {
        // Holds the main thread, as a starved machine does.
      }
      if (state.slowFrames) requestAnimationFrame(burn);
    };
    requestAnimationFrame(burn);
  });
  await page.locator("article.preview").evaluate((preview) => preview.scrollTo(0, 3000));
  await expect.poll(() => scrollTop(page, ".cm-scroller"), { timeout: 15000 }).toBeGreaterThan(0);
  // Eight slow frames, where the preview was moved in the third.
  await page.waitForTimeout(2400);
  await page.evaluate(() => {
    (window as unknown as { slowFrames: boolean }).slowFrames = false;
  });
  const [previewLine, editorLine] = [await topLine(page, "preview"), await topLine(page, "editor")];
  expect(Math.abs(editorLine - previewLine)).toBeLessThanOrEqual(4);
  expect(await scrollTop(page, "article.preview")).toBe(3000);
});

test("after the preview led, the editor leads again, and the count of frames has ended", async ({ page }) => {
  await openSplit(page);
  // Counts every frame the page asks for, so a count that never ended would show as frames asked for while nothing moves.
  await page.evaluate(() => {
    const state = window as unknown as { framesAsked: number };
    state.framesAsked = 0;
    const ask = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      state.framesAsked += 1;
      return ask(callback);
    };
  });
  const asked = () => page.evaluate(() => (window as unknown as { framesAsked: number }).framesAsked);
  await page.locator("article.preview").evaluate((preview) => preview.scrollTo(0, 3000));
  await expect.poll(() => scrollTop(page, ".cm-scroller")).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  const still = await asked();
  expect(still).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  // Other parts of the page ask for a frame now and then, one in this half second when this was
  // written. A count that never ended would ask for one every frame, 30 in half a second.
  expect((await asked()) - still).toBeLessThan(5);
  // The editor was settling while it followed. Its next scroll is the user's, and the preview follows it.
  await page.locator(".cm-scroller").evaluate((scroller) => scroller.scrollTo(0, 900));
  await expect.poll(() => scrollTop(page, "article.preview")).toBeLessThan(2000);
  await page.waitForTimeout(300);
  const [editorLine, previewLine] = [await topLine(page, "editor"), await topLine(page, "preview")];
  expect(editorLine).toBeLessThan(60);
  expect(Math.abs(previewLine - editorLine)).toBeLessThanOrEqual(4);
});

test("opening a note in split mode with its caret far down lines the preview up with the editor", async ({ page }) => {
  await openSplit(page);
  const other = note.replaceAll("paragraph", "passage");
  const caret = other.indexOf("Line 303 starts");
  await receive(page, { type: "openDocument", id: "Other.md", epoch: 2, text: other, profile: "all", selection: { anchor: caret, head: caret } });
  await expect(page.locator("article.preview p").first()).toContainText("passage");
  await expect.poll(() => scrollTop(page, "article.preview")).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  const [editorLine, previewLine] = [await topLine(page, "editor"), await topLine(page, "preview")];
  expect(editorLine).toBeGreaterThan(250);
  expect(Math.abs(previewLine - editorLine)).toBeLessThanOrEqual(4);
});

test("entering split mode lines the preview up with the editor and leaves the editor where it was", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Long.md", epoch: 1, text: note, profile: "all" });
  await expect(page.locator(".cm-content")).toContainText("Line 3 starts");
  await page.locator(".cm-scroller").evaluate((scroller) => scroller.scrollTo(0, 2400));
  await page.waitForTimeout(300);
  const before = await scrollTop(page, ".cm-scroller");
  await receive(page, { type: "setMode", mode: "split" });
  await expect.poll(() => scrollTop(page, "article.preview")).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  const [editorLine, previewLine] = [await topLine(page, "editor"), await topLine(page, "preview")];
  expect(Math.abs(previewLine - editorLine)).toBeLessThanOrEqual(4);
  expect(await scrollTop(page, ".cm-scroller")).toBe(before);
});

// Blank lines add source lines and no preview height, so anchors measured before them would put
// the preview 40 lines off.
test("after lines are added above, the panes still match by line", async ({ page }) => {
  await openSplit(page);
  await page.locator(".cm-scroller").evaluate((scroller) => scroller.scrollTo(0, 2400));
  await expect.poll(() => scrollTop(page, "article.preview")).toBeGreaterThan(0);
  await page.locator(".cm-content").click();
  await page.keyboard.press("Meta+ArrowUp");
  await page.keyboard.type("Added line\n");
  for (let i = 0; i < 40; i += 1) await page.keyboard.press("Enter");
  await expect(page.locator("article.preview p").first()).toHaveText("Added line");
  // Typing scrolls the caret into view on the next frame, which would undo a scroll made sooner.
  await page.waitForTimeout(300);
  await page.locator(".cm-scroller").evaluate((scroller) => scroller.scrollTo(0, 2400));
  await page.waitForTimeout(300);
  const [editorLine, previewLine] = [await topLine(page, "editor"), await topLine(page, "preview")];
  expect(editorLine).toBeGreaterThan(50);
  expect(Math.abs(previewLine - editorLine)).toBeLessThanOrEqual(4);
});

test("after the panes narrow and the preview rewraps, the panes still match by line", async ({ page }) => {
  await openSplit(page);
  await page.locator(".cm-scroller").evaluate((scroller) => scroller.scrollTo(0, 2400));
  await expect.poll(() => scrollTop(page, "article.preview")).toBeGreaterThan(0);
  await page.setViewportSize({ width: 760, height: 720 });
  await page.waitForTimeout(300);
  await page.locator(".cm-scroller").evaluate((scroller) => scroller.scrollTo(0, 4000));
  await page.waitForTimeout(300);
  const [editorLine, previewLine] = [await topLine(page, "editor"), await topLine(page, "preview")];
  expect(editorLine).toBeGreaterThan(100);
  expect(Math.abs(previewLine - editorLine)).toBeLessThanOrEqual(4);
});
