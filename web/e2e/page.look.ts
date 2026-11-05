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
  if (process.env.LOOK_HIDE) {
    await receive(page, { type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 15, maxLineWidth: 72, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: true } });
  }
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: readFileSync(required("LOOK_NOTE"), "utf8"), profile: "all" });
  await page.addStyleTag({ content: `html { background: ${appearance === "dark" ? "#1f1f21" : "#fbfbfa"}; }` });
  await page.locator(".cm-line").first().waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(required("LOOK_OUT"), `${required("LOOK_NAME")}.png`) });
});
