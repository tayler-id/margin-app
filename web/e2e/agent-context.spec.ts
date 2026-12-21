import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.571: Agent Context lists the files an agent loads with an open CLAUDE.md and the files it
// imports, reading each through readProjectFile, which this spec answers.

const files: Record<string, string> = {
  "CLAUDE.md": "# Root\nOne\nTwo\n",
  "docs/guide.md": "Guide @../shared/rules.md\n",
  "shared/rules.md": "Rules\n",
};

async function open(page: Page, id = "docs/CLAUDE.md", text = "Read @guide.md and @gone.md.\n"): Promise<void> {
  await openEditorPage(page);
  await page.evaluate((given) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; path?: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "readProjectFile" && message.type !== "showAgentFile") return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      if (message.type === "showAgentFile") return Promise.resolve(null);
      const text = given[message.path ?? ""];
      return Promise.resolve(text === undefined ? { missing: true } : { text });
    };
  }, files);
  await receive(page, { type: "openDocument", id, epoch: 1, text, profile: "all" });
  await page.locator(".cm-content").focus();
}

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Agent Context");
  await page.keyboard.press("Enter");
}

const list = (page: Page) => page.getByRole("listbox", { name: "Agent context" });

test("the list shows the files loaded with it, then its imports as a tree, and the note counts what an agent reads", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(list(page).getByRole("option")).toHaveText(["Loaded with itCLAUDE.md3 lines", "Importsdocs/guide.md1 line", "shared/rules.md1 line", "docs/gone.mdNot found"]);
  await expect(page.locator(".cm-outline-empty")).toHaveText("4 files and 6 lines with this one");
});

test("Enter on a file asks native to open or show it, and a row for a missing file does nothing", async ({ page }) => {
  await open(page);
  await run(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(list(page)).toHaveCount(0);
  expect((await sent(page)).filter((m) => (m as { type: string }).type === "showAgentFile")).toEqual([{ type: "showAgentFile", path: "docs/guide.md" }]);
});

test("a note that is no agent instruction file says so", async ({ page }) => {
  await open(page, "Notes.md", "# Notes\n");
  await run(page);
  await expect(page.locator(".toast")).toHaveText("Open a CLAUDE.md, AGENTS.md or GEMINI.md to see its context.");
});
