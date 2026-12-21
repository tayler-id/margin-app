import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M41.11: Complete as I Type. A 600 ms pause at the end of a paragraph of 3 or more words asks native
// for the rest of the sentence, which shows as grey text. Tab takes it as one undo step, and any other
// key, a click or a caret move drops it. Native's reply is this spec's.

const note = "# Pier\n\nThe pier runs fort\n\nAfter the pier.\n";

async function open(page: Page, text = note, caretAfter = "runs fort", complete = true, delay = 0): Promise<void> {
  await openEditorPage(page);
  await page.evaluate(([wait]) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "aiComplete") return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      return new Promise((resolve) => setTimeout(() => resolve({ text: " metres from the wall." }), wait));
    };
  }, [delay]);
  await receive(page, { type: "setAI", enabled: true, ...(complete ? { complete: true } : {}) });
  await receive(page, { type: "openDocument", id: "Pier.md", epoch: 1, text, profile: "all" });
  // WebKit types into the editor only once a click has put a selection in it.
  await page.locator(".cm-line").first().click();
  await receive(page, { type: "runCommand", name: "caret", text: caretAfter });
}

const asked = async (page: Page) => (await page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent)).filter(({ type }) => type === "aiComplete");
const ghost = (page: Page) => page.locator(".cm-ghost");
/** The note's text: what is unsaved, or else what the page last saved, since a pause of 400 ms saves it. */
async function noteText(page: Page): Promise<string | null> {
  const unsaved = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (unsaved) return unsaved.text;
  const saves = await page.evaluate(() => (window as unknown as { __sent: { type: string; text: string }[] }).__sent.filter(({ type }) => type === "save").map(({ text }) => text));
  return saves.at(-1) ?? null;
}

test("a pause at a paragraph's end shows the rest of the sentence, and Tab takes it as one undo step", async ({ page }) => {
  await open(page);
  await page.keyboard.type("y");
  await expect(ghost(page)).toHaveText(" metres from the wall.");
  expect(await asked(page)).toEqual([{ type: "aiComplete", id: "Pier.md", text: "The pier runs forty", heading: "Pier" }]);
  expect(await noteText(page)).toBe(note.replace("fort\n", "forty\n"));
  await page.keyboard.press("Tab");
  await expect(ghost(page)).toHaveCount(0);
  expect(await noteText(page)).toBe(note.replace("fort\n", "forty metres from the wall.\n"));
  await page.keyboard.press("Meta+z");
  expect(await noteText(page)).toBe(note.replace("fort\n", "forty\n"));
});

test("another key, a click and a caret move each drop the grey text", async ({ page }) => {
  await open(page);
  await page.keyboard.type("y");
  await expect(ghost(page)).toBeVisible();
  await page.keyboard.type(",");
  await expect(ghost(page)).toHaveCount(0);
  expect(await noteText(page)).toBe(note.replace("fort\n", "forty,\n"));
  await page.keyboard.type(" and");
  await expect(ghost(page)).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(ghost(page)).toHaveCount(0);
  await page.keyboard.press("End");
  await page.keyboard.type("y");
  await expect(ghost(page)).toBeVisible();
  await page.locator(".cm-line", { hasText: "After the pier." }).click();
  await expect(ghost(page)).toHaveCount(0);
});

test("a reply that comes after more typing is dropped", async ({ page }) => {
  await open(page, note, "runs fort", true, 400);
  await page.keyboard.type("y");
  await expect.poll(() => asked(page)).toHaveLength(1);
  await page.keyboard.type(" metres");
  await page.waitForTimeout(500);
  await expect(ghost(page)).toHaveCount(0);
});

for (const [name, text, after, complete] of [
  ["in a code block", "# Pier\n\n```\nlet pier = forty runs fort\n\n```\n", "runs fort", true],
  ["in front matter", "---\ntitle: The pier runs fort\n---\n# Pier\n", "runs fort", true],
  ["in a table", "| Post | Note |\n| --- | --- |\n| North | the pier runs fort\n", "runs fort", true],
  ["in a note kept out of AI", "---\nai: false\n---\n# Pier\n\nThe pier runs fort\n", "runs fort", true],
  ["in a paragraph of under 3 words", "# Pier\n\nPier fort\n", "Pier fort", true],
  ["before a paragraph's end", "# Pier\n\nThe pier runs fort and on\n", "runs fort", true],
  ["with the switch off", note, "runs fort", false],
] as const) {
  test(`nothing is asked ${name}`, async ({ page }) => {
    await open(page, text, after, complete);
    await page.keyboard.type("y");
    await page.waitForTimeout(900);
    expect(await asked(page)).toEqual([]);
    await expect(ghost(page)).toHaveCount(0);
  });
}

test("Tab with no grey text does what it did", async ({ page }) => {
  await open(page, "# Pier\n\n- one\n- two", "- two", true);
  await page.keyboard.press("Tab");
  expect(await noteText(page)).toBe("# Pier\n\n- one\n  - two");
});
