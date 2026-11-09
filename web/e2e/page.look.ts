import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`make look needs ${name}`);
  return value;
};

// The glass and the native chrome do not draw here, so a solid backdrop stands in for them.
test("renders a note on the editor page", async ({ page }) => {
  const appearance = required("LOOK_APPEARANCE");
  if (appearance !== "light" && appearance !== "dark") throw new Error(`APPEARANCE is ${appearance}`);
  await page.emulateMedia({ colorScheme: appearance });
  await page.setViewportSize({ width: Number(required("LOOK_WIDTH")), height: Number(required("LOOK_HEIGHT")) });
  await openEditorPage(page);
  // ROWS=<file> answers a base's evaluateBase with the rows in that file, as native would.
  if (process.env.LOOK_ROWS) {
    const rows: unknown = JSON.parse(readFileSync(process.env.LOOK_ROWS, "utf8"));
    await page.evaluate((answer) => {
      const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
      const previous = margin.postMessage;
      margin.postMessage = (message) => (message.type === "evaluateBase" ? Promise.resolve(answer) : previous(message));
    }, rows);
  }
  if (process.env.LOOK_HIDE) {
    await receive(page, { type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 15, maxLineWidth: 72, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: true } });
  }
  const text = readFileSync(required("LOOK_NOTE"), "utf8");
  // CARET=end puts the caret at the note's end, where a calc note's footer total shows.
  const caret = process.env.LOOK_CARET === "end" ? { selection: { anchor: text.length, head: text.length } } : {};
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all", ...caret });
  // MODE=preview or split shows the rendered note.
  if (process.env.LOOK_MODE) await receive(page, { type: "setMode", mode: process.env.LOOK_MODE });
  await page.addStyleTag({ content: `html { background: ${appearance === "dark" ? "#1f1f21" : "#fbfbfa"}; }` });
  // In preview mode the editor is hidden, so this waits for its lines to exist, not to show.
  await page.locator(".cm-line").first().waitFor({ state: process.env.LOOK_MODE === "preview" ? "attached" : "visible" });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(required("LOOK_OUT"), `${required("LOOK_NAME")}.png`) });
});
