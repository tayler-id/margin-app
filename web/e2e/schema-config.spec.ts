import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M21.3: .margin/schema.json holds the naming convention and the field groups. Native sends the
// file's text and the page reads it. A file that cannot be used keeps the defaults and says why.

async function open(page: Page): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "", profile: "all" });
}

const toast = (page: Page) => page.locator(".toast");

test("a file that is not JSON shows a toast that names the file and the fault", async ({ page }) => {
  await open(page);
  await receive(page, { type: "schemaConfig", text: "{ not json" });
  await expect(toast(page)).toHaveText("Margin could not use .margin/schema.json. It is not valid JSON.");
});

test("a fault inside the file is named too, and so is one native found reading it", async ({ page }) => {
  await open(page);
  await receive(page, { type: "schemaConfig", text: '{"version": 1, "naming": {"pk": "pk {table}"}}' });
  await expect(toast(page)).toHaveText('Margin could not use .margin/schema.json. Its naming for pk, "pk {table}", holds a character a name cannot.');
  await open(page);
  await receive(page, { type: "schemaConfig", problem: "It is larger than 1 MB." });
  await expect(toast(page)).toHaveText("Margin could not use .margin/schema.json. It is larger than 1 MB.");
});

test("a good file and no file at all show nothing", async ({ page }) => {
  await open(page);
  await receive(page, { type: "schemaConfig", text: '{"version": 1, "naming": {"pk": "{table}_pkey"}}' });
  await receive(page, { type: "schemaConfig" });
  await page.waitForTimeout(400);
  await expect(toast(page)).toHaveCount(0);
});
