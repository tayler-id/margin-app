import { expect, test } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M39.8: when Sparkle finds an update, native tells the page, and the footer shows Update to x.y.z.
// A click asks native to install it, and the button goes when native says no update waits.

test("the footer offers the update native found, a click asks native to install it, and it goes when the offer does", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "Words\n", profile: "all", selection: { anchor: 0, head: 0 } });
  const button = page.locator("footer.counts").getByRole("button", { name: "Update to 0.1.7" });
  await expect(button).toHaveCount(0);
  await receive(page, { type: "updateOffer", version: "0.1.7" });
  await expect(button).toBeVisible();
  await button.click();
  expect((await sent(page)).filter((message) => (message as { type?: string }).type === "installUpdate")).toEqual([{ type: "installUpdate" }]);
  await receive(page, { type: "updateOffer" });
  await expect(button).toHaveCount(0);
});
