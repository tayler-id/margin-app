import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

const written = { relativePath: "attachments/2026-11-01 14.20.03.png" };
const pngBytes = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

async function openNote(page: Page, id: string, text: string, options: Parameters<typeof openEditorPage>[1] = {}, readOnly?: string): Promise<void> {
  await openEditorPage(page, options);
  await receive(page, { type: "openDocument", id, epoch: 1, text, profile: "all", selection: { anchor: text.length, head: text.length }, ...(readOnly ? { readOnly } : {}) });
  await page.locator(".cm-content").focus();
}

/** Sends the editor a paste or a drop whose data holds a PNG file, and plain text when given. */
async function deliver(page: Page, kind: "paste" | "drop", text?: string, at?: { x: number; y: number }): Promise<void> {
  await page.evaluate(
    ({ kind, bytes, text, at }) => {
      const target = document.querySelector(".cm-content");
      if (!target) throw new Error("no editor content");
      const data = new DataTransfer();
      if (text !== undefined) data.setData("text/plain", text);
      data.items.add(new File([new Uint8Array(bytes)], "shot.png", { type: "image/png" }));
      const event =
        kind === "paste"
          ? new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data })
          : new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data, clientX: at?.x ?? 0, clientY: at?.y ?? 0 });
      const field = kind === "paste" ? "clipboardData" : "dataTransfer";
      if (!(event as unknown as Record<string, unknown>)[field]) Object.defineProperty(event, field, { value: data });
      target.dispatchEvent(event);
    },
    { kind, bytes: pngBytes, text, at },
  );
}

/** The note's text: what a flush returns, or the last autosave when that already wrote it. */
async function noteText(page: Page): Promise<string | undefined> {
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (flushed) return flushed.text;
  const saves = (await sent(page)).filter((m) => (m as { type: string }).type === "save") as { text: string }[];
  return saves.at(-1)?.text;
}

const images = async (page: Page) => (await sent(page)).filter((m) => (m as { type: string }).type === "pasteImage");

test("pasting an image sends it to native and inserts a link to the file it wrote", async ({ page }) => {
  await openNote(page, "Note.md", "Look: ", { imageReplies: [written] });
  await deliver(page, "paste");
  await expect.poll(() => noteText(page)).toBe("Look: ![](attachments/2026-11-01%2014.20.03.png)");
  expect(await images(page)).toEqual([{ type: "pasteImage", mime: "image/png", base64: "iVBORw0KGgo=" }]);
  await page.keyboard.type("!");
  expect(await noteText(page)).toBe("Look: ![](attachments/2026-11-01%2014.20.03.png)!");
});

test("the link is relative to the note's own folder", async ({ page }) => {
  await openNote(page, "Journal/2026/Café.md", "", { imageReplies: [written] });
  await deliver(page, "paste");
  await expect.poll(() => noteText(page)).toBe("![](../../attachments/2026-11-01%2014.20.03.png)");
});

test("an image wins over the text that came with it on the clipboard", async ({ page }) => {
  await openNote(page, "Note.md", "", { imageReplies: [written] });
  await deliver(page, "paste", "shot.png");
  await expect.poll(() => noteText(page)).toBe("![](attachments/2026-11-01%2014.20.03.png)");
});

test("dropping an image inserts its link where it dropped", async ({ page }) => {
  await openNote(page, "Note.md", "before after", { imageReplies: [written] });
  const at = await page.evaluate(() => {
    const line = document.querySelector(".cm-line");
    const text = line?.firstChild;
    if (!text) throw new Error("no line text");
    const range = document.createRange();
    range.setStart(text, 7);
    range.setEnd(text, 7);
    const box = range.getBoundingClientRect();
    return { x: box.left, y: box.top + box.height / 2 };
  });
  await deliver(page, "drop", undefined, at);
  await expect.poll(() => noteText(page)).toBe("before ![](attachments/2026-11-01%2014.20.03.png)after");
});

test("text typed while native writes the image moves the spot it goes to", async ({ page }) => {
  await openNote(page, "Note.md", "Look: ", { imageReplies: [written], imageDelayMs: 800 });
  await deliver(page, "paste");
  await page.keyboard.type("nice");
  await page.keyboard.press("Meta+ArrowLeft");
  await page.keyboard.type("Oh, ");
  await expect.poll(() => noteText(page)).toBe("Oh, Look: ![](attachments/2026-11-01%2014.20.03.png)nice");
});

test("a paste native could not write says why and leaves the note as it was", async ({ page }) => {
  await openNote(page, "Note.md", "Look: ", { imageReplies: ["The disk is full."] });
  await deliver(page, "paste");
  await expect(page.locator(".toast")).toHaveText("Could not paste the image. The disk is full.");
  await page.keyboard.type("!");
  expect(await noteText(page)).toBe("Look: !");
});

test("a read-only note takes no image", async ({ page }) => {
  await openNote(page, "Note.md", "Look: ", { imageReplies: [written] }, "Margin can only edit UTF-8 and UTF-16 files.");
  await deliver(page, "paste");
  await page.waitForTimeout(300);
  expect(await images(page)).toEqual([]);
});
