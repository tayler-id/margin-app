import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.61: a handle beside the block under the pointer. Dragging it shows a line where the block
// will land, and letting go moves the block there.

const note = "One.\n\nTwo.\n\nThree.\n\nFour.\n";

async function open(page: Page, text = note, extra: Record<string, unknown> = {}): Promise<() => Promise<string>> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Plan.md", epoch: 1, text, profile: "all", ...extra });
  await page.locator(".cm-line").first().waitFor();
  let last = text;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

const handle = (page: Page) => page.locator(".cm-drag-handle");
const line = (page: Page) => page.locator(".cm-drop-line");
async function box(page: Page, text: string): Promise<{ x: number; y: number; width: number; height: number }> {
  const found = await page.locator(".cm-line", { hasText: text }).first().boundingBox();
  if (!found) throw new Error(`no line holds ${text}`);
  return found;
}
/** Puts the pointer over the line that holds `text`, and then on the handle that shows beside it. */
async function grip(page: Page, text: string): Promise<{ x: number; y: number }> {
  const over = await box(page, text);
  await page.mouse.move(over.x + 60, over.y + over.height / 2);
  await expect(handle(page)).toBeVisible();
  const found = await handle(page).boundingBox();
  if (!found) throw new Error("the handle has no box");
  const at = { x: found.x + found.width / 2, y: found.y + found.height / 2 };
  await page.mouse.move(at.x, at.y);
  return at;
}

test("the handle stands beside the block under the pointer, and a drag to below another block moves the block there as one undo step", async ({ page }) => {
  // The caret starts in another block, so where it is after the drop is the drop's doing.
  const text = await open(page, note, { selection: { anchor: note.indexOf("Four") + 2, head: note.indexOf("Four") + 2 } });
  await expect(handle(page)).toBeHidden();
  const one = await box(page, "One.");
  const at = await grip(page, "One.");
  // Beside the block's first line, and to the left of its words.
  expect(Math.abs(at.y - (one.y + one.height / 2))).toBeLessThan(8);
  expect(at.x).toBeLessThan(one.x + 30);
  await expect(line(page)).toBeHidden();
  await page.mouse.down();
  const three = await box(page, "Three.");
  const four = await box(page, "Four.");
  await page.mouse.move(at.x, three.y + three.height + 4, { steps: 8 });
  // The line stands between Three and Four, where the block will land.
  await expect(line(page)).toBeVisible();
  const mark = await line(page).boundingBox();
  expect(mark && mark.y > three.y + three.height - 2 && mark.y < four.y + 2).toBe(true);
  expect(await text()).toBe(note);
  await page.mouse.up();
  expect(await text()).toBe("Two.\n\nThree.\n\nOne.\n\nFour.\n");
  await expect(line(page)).toBeHidden();
  // The caret is at the block that moved, and one undo puts it back.
  await page.keyboard.type("X");
  expect(await text()).toBe("Two.\n\nThree.\n\nXOne.\n\nFour.\n");
  await page.keyboard.press("Meta+z");
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(note);
});

test("a drag to above the first block moves the block to the top, and a drop where the block stands moves nothing", async ({ page }) => {
  const text = await open(page);
  const at = await grip(page, "Three.");
  await page.mouse.down();
  const one = await box(page, "One.");
  await page.mouse.move(at.x, one.y + 2, { steps: 8 });
  await expect(line(page)).toBeVisible();
  await page.mouse.up();
  expect(await text()).toBe("Three.\n\nOne.\n\nTwo.\n\nFour.\n");

  // Just below itself is where it stands, so no line shows and nothing moves.
  const again = await grip(page, "One.");
  await page.mouse.down();
  const own = await box(page, "One.");
  await page.mouse.move(again.x, own.y + own.height + 3, { steps: 4 });
  await expect(line(page)).toBeHidden();
  await page.mouse.up();
  expect(await text()).toBe("Three.\n\nOne.\n\nTwo.\n\nFour.\n");
});

test("Esc gives the drag up", async ({ page }) => {
  const text = await open(page);
  const at = await grip(page, "One.");
  await page.mouse.down();
  const four = await box(page, "Four.");
  await page.mouse.move(at.x, four.y + four.height + 4, { steps: 8 });
  await expect(line(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(line(page)).toBeHidden();
  await page.mouse.up();
  expect(await text()).toBe(note);
});

test("a list item is dragged among the items of its list, and a heading takes its section with it", async ({ page }) => {
  const text = await open(page, "# A\n\nalpha\n\n- one\n- two\n- three\n\n# B\n\nbeta\n");
  const at = await grip(page, "three");
  await page.mouse.down();
  const one = await box(page, "one");
  await page.mouse.move(at.x, one.y + 1, { steps: 6 });
  await page.mouse.up();
  expect(await text()).toBe("# A\n\nalpha\n\n- three\n- one\n- two\n\n# B\n\nbeta\n");

  const head = await grip(page, "B");
  await page.mouse.down();
  const first = await box(page, "A");
  await page.mouse.move(head.x, first.y + 1, { steps: 8 });
  await page.mouse.up();
  expect(await text()).toBe("# B\n\nbeta\n\n# A\n\nalpha\n\n- three\n- one\n- two\n");
});

test("a read-only note has no handle, and an edit takes the handle away", async ({ page }) => {
  await open(page, note, { readOnly: "This file is locked." });
  const one = await box(page, "One.");
  await page.mouse.move(one.x + 60, one.y + one.height / 2);
  await page.waitForTimeout(200);
  await expect(handle(page)).toBeHidden();

  await open(page);
  await grip(page, "Two.");
  await page.locator(".cm-content").focus();
  await page.keyboard.type("a");
  await expect(handle(page)).toBeHidden();
});

test("beside a paragraph that wraps, the handle stands at its first line", async ({ page }) => {
  await open(page, "A paragraph with words enough to wrap onto a second line and a third line when the page is this narrow, and then a few more.\n\nTwo.\n");
  await page.setViewportSize({ width: 420, height: 640 });
  // The editor measures its lines again in the frame after a resize.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.waitForTimeout(150);
  const over = await box(page, "A paragraph");
  expect(over.height).toBeGreaterThan(50);
  await page.mouse.move(over.x + 60, over.y + over.height - 6);
  await expect(handle(page)).toBeVisible();
  const found = await handle(page).boundingBox();
  // The pointer is on the last line, and the handle is at the first.
  expect(found && found.y + found.height / 2 < over.y + 24).toBe(true);
});
