import { expect, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

/**
 * Text before, the keys pressed, and the text after. A key written `type:<text>` types that text,
 * and `paste:<text>` pastes it as plain text from the clipboard.
 */
export type Case = [before: string, keys: string[], after: string];

let opened = 0;

/**
 * Opens `before` as a new note with the caret at `|`, or the selection from `«` to `»`, presses
 * `keys`, and returns the note's text. After a caret case it types a mark first, so `|` in the
 * result shows where the caret ended.
 */
async function edit(page: Page, before: string, keys: string[]): Promise<string> {
  const selecting = before.includes("«");
  const anchor = selecting ? before.indexOf("«") : before.indexOf("|");
  const head = selecting ? before.indexOf("»") - 1 : anchor;
  if (anchor < 0 || head < anchor) throw new Error(`no caret or selection in ${JSON.stringify(before)}`);
  opened += 1;
  const text = before.replace(/[|«»]/g, "");
  await receive(page, { type: "openDocument", id: `Case ${opened}.md`, epoch: opened, text, profile: "all", selection: { anchor, head } });
  await page.locator(".cm-content").focus();
  for (const key of keys) {
    if (key.startsWith("type:")) await page.keyboard.type(key.slice(5));
    else if (key.startsWith("paste:")) await paste(page, key.slice(6));
    else await page.keyboard.press(key);
  }
  if (!selecting) await page.keyboard.type("§");
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (!flushed) return text;
  return flushed.text.replace("§", "|");
}

/** Sends the editor a paste event that carries `text` as plain text, the way ⌘V delivers the clipboard. */
async function paste(page: Page, text: string): Promise<void> {
  await page.evaluate((text) => {
    const target = document.querySelector(".cm-content");
    if (!target) throw new Error("no editor content to paste into");
    const data = new DataTransfer();
    data.setData("text/plain", text);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data });
    if (!event.clipboardData) Object.defineProperty(event, "clipboardData", { value: data });
    target.dispatchEvent(event);
  }, text);
}

/** Runs every case on one page and reports each one that differs. `settings` are sent before the first case. */
export async function checkEdits(page: Page, cases: Case[], settings?: Record<string, unknown>): Promise<void> {
  await openEditorPage(page);
  if (settings) await receive(page, { type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: false, ...settings } });
  for (const [before, keys, after] of cases) {
    expect.soft(await edit(page, before, keys), `${JSON.stringify(before)} then ${keys.join(" ")}`).toBe(after);
  }
}
