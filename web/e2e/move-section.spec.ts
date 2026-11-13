import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.18: Move Section to New Note… sends the caret's section to native, which asks, writes the
// new note and answers the open note's edits. This spec answers for native.

const text = "# Harbour\n\nSee [[#Posts]].\n\n## Sizes\n\nForty.\n\n### Posts\n\nTwelve.\n\n## Light\n\nLow.\n";
const from = text.indexOf("## Sizes");
const to = text.indexOf("## Light");

async function open(page: Page, caret: number, options: { readOnly?: string; delay?: number; note?: string; fail?: boolean } = {}): Promise<() => Promise<string>> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await page.evaluate(
    ([edits, delay, fail]) => {
      const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
      const previous = margin.postMessage;
      margin.postMessage = (message) => {
        if (message.type !== "moveSection") return previous(message);
        (window as unknown as { __sent: unknown[] }).__sent.push(message);
        return new Promise((resolve, reject) => setTimeout(() => (fail ? reject(new Error("native refused")) : resolve({ edits })), delay));
      };
    },
    [
      [
        { from: text.indexOf("[[#Posts]]") + 2, to: text.indexOf("[[#Posts]]") + 2, insert: "Sizes" },
        { from, to, insert: "[[Sizes]]\n\n" },
      ],
      options.delay ?? 0,
      options.fail ?? false,
    ] as const,
  );
  await receive(page, { type: "openDocument", id: "Notes/Harbour.md", epoch: 4, text: options.note ?? text, profile: "all", selection: { anchor: caret, head: caret }, ...(options.readOnly ? { readOnly: options.readOnly } : {}) });
  await page.locator(".cm-content").focus();
  let last = text;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Move Section to New Note");
  await page.keyboard.press("Enter");
}

const moves = async (page: Page) => ((await sent(page)) as { type: string }[]).filter(({ type }) => type === "moveSection");

test("the caret's section goes to native with the new note's text and its headings", async ({ page }) => {
  await open(page, text.indexOf("Forty"));
  await run(page);
  await expect.poll(() => moves(page)).toHaveLength(1);
  expect(await moves(page)).toEqual([
    { type: "moveSection", id: "Notes/Harbour.md", epoch: 4, text, from, to, body: "# Sizes\n\nForty.\n\n## Posts\n\nTwelve.\n", headings: ["Sizes", "Posts"] },
  ]);
});

test("native's edits land as one step that one ⌘Z takes back", async ({ page }) => {
  const read = await open(page, text.indexOf("Forty"));
  await run(page);
  await expect.poll(read).toBe("# Harbour\n\nSee [[Sizes#Posts]].\n\n[[Sizes]]\n\n## Light\n\nLow.\n");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+z");
  expect(await read()).toBe(text);
});

test("above the first heading a notice says where to put the caret, and nothing is sent", async ({ page }) => {
  await open(page, 0, { note: `Words before any heading.\n\n${text}` });
  await run(page);
  await expect(page.locator(".toast")).toHaveText("Put the caret in a section under a heading to move it.");
  expect(await moves(page)).toEqual([]);
});

test("a reply native could not give leaves the note and says so", async ({ page }) => {
  await open(page, text.indexOf("Forty"), { fail: true });
  await run(page);
  await expect(page.locator(".toast")).toHaveText("Margin could not move the section.");
  // The note's last line is empty, so its lines joined are the text.
  expect((await page.locator(".cm-line").allTextContents()).join("\n")).toBe(text);
});

test("a read-only note sends nothing", async ({ page }) => {
  await open(page, text.indexOf("Forty"), { readOnly: "This file is locked." });
  await run(page);
  await page.waitForTimeout(300);
  expect(await moves(page)).toEqual([]);
});

test("a note that changed while native asked is not changed by the answer", async ({ page }) => {
  await open(page, text.indexOf("Low"), { delay: 400 });
  await run(page);
  await expect.poll(() => moves(page)).toHaveLength(1);
  await page.locator(".cm-content").focus();
  await page.keyboard.type("Z");
  await page.waitForTimeout(600);
  // The page saved on its own meanwhile, so a flush has nothing new to give, and the lines are read.
  expect((await page.locator(".cm-line").allTextContents()).join("\n")).toBe(text.replace("Low.", "ZLow."));
});
