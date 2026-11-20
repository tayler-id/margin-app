import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M41.6: Recognize Text asks native for the text of the image at the caret, or a PDF the caret's
// line links, and lands it below that line as a proposal. Native's reply is this spec's.

const note = "# Pier\n\n![Scan of the pier](attachments/Pier%20scan.png)\n\nAfter the scan.\n";
const read = "**Harbour notes**\n\n- Check the lamps\n- Count the posts";

async function open(page: Page, reply: unknown, text = note): Promise<void> {
  await openEditorPage(page);
  await page.evaluate((answer) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "recognizeText") return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      return Promise.resolve(answer);
    };
  }, reply);
  await receive(page, { type: "openDocument", id: "Trip/Pier.md", epoch: 1, text, profile: "all", selection: { anchor: text.indexOf("Scan"), head: text.indexOf("Scan") } });
  await page.locator(".cm-content").focus();
}

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Recognize Text");
  await page.keyboard.press("Enter");
}

const asked = async (page: Page) => (await sent(page)).filter((message) => (message as { type: string }).type === "recognizeText");
const unsaved = async (page: Page) => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;

test("the image's text lands below its line as a proposal, and the note changes only on Accept", async ({ page }) => {
  await open(page, { markdown: read });
  await run(page);
  expect(await asked(page)).toEqual([{ type: "recognizeText", id: "Trip/Pier.md", path: "attachments/Pier%20scan.png" }]);
  const proposal = page.getByRole("region", { name: "AI proposal" });
  await expect(proposal).toBeVisible();
  expect(await unsaved(page)).toBeNull();
  await proposal.getByRole("button", { name: "Accept All" }).click();
  expect(await unsaved(page)).toBe(note.replace("Pier%20scan.png)\n", `Pier%20scan.png)\n\n${read}\n`));
});

test("native's reason shows when it read nothing, and the note stays as it was", async ({ page }) => {
  await open(page, { problem: "Pier scan.png is still downloading from iCloud." });
  await run(page);
  await expect(page.locator(".toast").last()).toHaveText("Pier scan.png is still downloading from iCloud.");
  await expect(page.getByRole("region", { name: "AI proposal" })).toHaveCount(0);
  expect(await unsaved(page)).toBeNull();
});

test("a line with no image or PDF asks native for nothing and says where to put the caret", async ({ page }) => {
  const text = "# Pier\n\nScan of the pier.\n";
  await open(page, { markdown: read }, text);
  await run(page);
  await expect(page.locator(".toast")).toHaveText("Put the caret on an image, or on a line that links a PDF.");
  expect(await asked(page)).toEqual([]);
});
