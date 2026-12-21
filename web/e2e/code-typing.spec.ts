import { expect, test } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// Issue #6 in the built page: with the caret in a SQL block the editor asks macOS for no capitals
// and no corrections, so table: stays lowercase, and in prose it asks for both as before.

const text = "Words here\n\n```sql\ntable:users\n```\n";

test("the editor asks for no capitals in a code block and for capitals in prose", async ({ page }) => {
  await openEditorPage(page);
  const at = text.indexOf("users");
  await receive(page, { type: "openDocument", id: "Code.md", epoch: 1, text, profile: "all", selection: { anchor: at, head: at } });
  const content = page.locator(".cm-content");
  await expect(content).toHaveAttribute("autocapitalize", "off");
  await expect(content).toHaveAttribute("autocorrect", "off");
  await receive(page, { type: "openDocument", id: "Code.md", epoch: 2, text, profile: "all", selection: { anchor: 3, head: 3 } });
  await expect(content).toHaveAttribute("autocapitalize", "sentences");
  await expect(content).toHaveAttribute("autocorrect", "on");
});
