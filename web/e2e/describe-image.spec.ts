import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M41.7: Describe Image asks native what the image is, opens the Alt text and caption sheet with a
// bar that says what goes to Claude, and on Send fills the fields from Claude's alt text and caption,
// which the user saves or cancels. Native's replies are this spec's.

const note = "# Pier\n\n![](attachments/lamp.png)\n\nAfter the lamp.\n";
const claude = { model: "claude-opus-5-5", rates: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, pricesDate: "2026-10-06" };
const plan = { name: "lamp.png", bytes: 1234567, tokens: 4784 };
const described = { alt: "A brass lamp on the north pier", caption: "The north lamp at dusk" };

async function open(page: Page, replies: { plan: unknown; described?: unknown }, withClaude = true): Promise<void> {
  await openEditorPage(page);
  await page.evaluate((answers) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "imageToDescribe" && message.type !== "describeImage") return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      return Promise.resolve(message.type === "imageToDescribe" ? answers.plan : answers.described);
    };
  }, replies);
  await receive(page, { type: "setAI", enabled: true, ...(withClaude ? { claude } : {}) });
  await receive(page, { type: "openDocument", id: "Trip/Pier.md", epoch: 1, text: note, profile: "all", selection: { anchor: note.indexOf("lamp"), head: note.indexOf("lamp") } });
  await page.locator(".cm-content").focus();
}

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Describe Image");
  await page.keyboard.press("Enter");
}

const asked = async (page: Page, type: string) => (await sent(page)).filter((message) => (message as { type: string }).type === type);
const unsaved = async (page: Page) => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;
const sheet = (page: Page) => page.getByRole("dialog", { name: "Alt text and caption" });
const bar = (page: Page) => sheet(page).getByRole("group", { name: "Before this leaves your Mac" });

test("the sheet says what goes to Claude, Send fills the alt text and caption, and Save writes them", async ({ page }) => {
  await open(page, { plan, described });
  await run(page);
  await expect(bar(page)).toContainText("Claude gets lamp.png, an image of 1.2 MB, an estimated cost of about $0.02, before thinking.");
  expect(await asked(page, "imageToDescribe")).toEqual([{ type: "imageToDescribe", id: "Trip/Pier.md", path: "attachments/lamp.png" }]);
  expect(await asked(page, "describeImage")).toEqual([]);
  await bar(page).getByRole("button", { name: "Send" }).click();
  await expect(sheet(page).getByRole("textbox", { name: "Alt text" })).toHaveValue("A brass lamp on the north pier");
  await expect(sheet(page).getByRole("textbox", { name: "Caption" })).toHaveValue("The north lamp at dusk");
  await expect(bar(page)).toHaveCount(0);
  expect(await asked(page, "describeImage")).toEqual([{ type: "describeImage", id: "Trip/Pier.md", path: "attachments/lamp.png" }]);
  expect(await unsaved(page)).toBeNull();
  await sheet(page).getByRole("button", { name: "Save" }).click();
  expect(await unsaved(page)).toBe(note.replace("![](attachments/lamp.png)", '![A brass lamp on the north pier](attachments/lamp.png "The north lamp at dusk")'));
});

test("Cancel before Send sends the image nowhere and writes nothing", async ({ page }) => {
  await open(page, { plan, described });
  await run(page);
  await expect(bar(page)).toBeVisible();
  await sheet(page).getByRole("button", { name: "Cancel" }).click();
  await expect(sheet(page)).toHaveCount(0);
  expect(await asked(page, "describeImage")).toEqual([]);
  expect(await unsaved(page)).toBeNull();
});

test("Claude's problem shows in the bar and the fields stay as they were", async ({ page }) => {
  await open(page, { plan, described: { problem: "Claude is busy. Try again soon." } });
  await run(page);
  await bar(page).getByRole("button", { name: "Send" }).click();
  await expect(bar(page)).toContainText("Claude is busy. Try again soon.");
  await expect(bar(page).getByRole("button", { name: "Send" })).toHaveCount(0);
  await expect(sheet(page).getByRole("textbox", { name: "Alt text" })).toHaveValue("");
});

test("native's reason shows and no sheet opens", async ({ page }) => {
  await open(page, { plan: { problem: "lamp.png is still downloading from iCloud." } });
  await run(page);
  await expect(page.locator(".toast").last()).toHaveText("lamp.png is still downloading from iCloud.");
  await expect(sheet(page)).toHaveCount(0);
});

test("with the on-device model it says Describe Image needs Claude and asks native nothing", async ({ page }) => {
  await open(page, { plan }, false);
  await run(page);
  await expect(page.locator(".toast").last()).toHaveText("Describe Image needs Claude. Choose Claude in Settings, AI.");
  expect(await asked(page, "imageToDescribe")).toEqual([]);
});
