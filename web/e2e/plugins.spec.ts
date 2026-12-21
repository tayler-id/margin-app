import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M32.4 in the built page. A plugin's frame loads only in the real app, so here no plugin starts:
// these hold that its rows reach the palette and the slash menu, that its frame is made hidden and
// sandboxed, and that a run before the plugin starts changes nothing and says so. A plugin's run
// through the real page and shim is AppTests' PluginRunTests.

const wordcount = { name: "wordcount", commands: [{ id: "count", title: "Count Words" }], slash: [{ id: "stamp", title: "Word Stamp" }], blocks: [] };

async function open(page: Page, text: string): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all", selection: { anchor: text.length, head: text.length } });
  await receive(page, { type: "setPlugins", plugins: [wordcount] });
}

const noteText = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".cm-line")].map((node) => node.textContent).join("\n"));

test("a plugin that is on gets a hidden frame with scripts alone, which goes when it is turned off", async ({ page }) => {
  await open(page, "Words\n");
  const frame = page.locator('iframe[title="Plugin wordcount"]');
  await expect(frame).toHaveAttribute("sandbox", "allow-scripts");
  await expect(frame).toHaveAttribute("src", "margin-plugin://wordcount/");
  await expect(frame).toBeHidden();
  await receive(page, { type: "setPlugins", plugins: [] });
  await expect(frame).toHaveCount(0);
});

test("a plugin's command is in the palette with its plugin's name, and a run before it starts says so", async ({ page }) => {
  await open(page, "Words\n");
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Count Words");
  await expect(page.getByRole("option", { name: /Count Words \(wordcount\)/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toHaveText("wordcount has not started yet.");
  expect(await noteText(page)).toBe("Words\n");
});

test("a plugin's slash row is under Plugins, and a run before it starts leaves what was typed", async ({ page }) => {
  await open(page, "");
  await page.locator(".cm-content").focus();
  await page.keyboard.type("/stamp");
  const row = page.locator(".cm-tooltip-autocomplete li .cm-completionLabel");
  await expect(row).toHaveText(["Word Stamp (wordcount)"]);
  await expect(page.locator(".cm-tooltip-autocomplete completion-section")).toHaveText(["Plugins"]);
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toHaveText("wordcount has not started yet.");
  expect(await noteText(page)).toBe("/stamp");
});

test("a block in a language a plugin draws stays plain code, highlighted by nothing and by no cached highlight, while the plugin has not started", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "```js\nconst a = 1;\n```\n\n```ts\nconst b = 2;\n```\n", profile: "all" });
  // With no plugin, both blocks are highlighted, and the js block's highlight is cached.
  await receive(page, { type: "setMode", mode: "preview" });
  await expect(page.locator(".preview pre.shiki")).toHaveCount(2);
  // Turning the plugin on draws the preview again, with neither the highlighter nor its cache taking the block.
  await receive(page, { type: "setPlugins", plugins: [{ name: "drawer", commands: [], slash: [], blocks: ["js"] }] });
  await expect(page.locator(".preview pre.shiki")).toHaveCount(1);
  await expect(page.locator(".preview pre.shiki")).toContainText("const b = 2;");
  await expect(page.locator(".preview pre > code.language-js")).toHaveText("const a = 1;");
});
