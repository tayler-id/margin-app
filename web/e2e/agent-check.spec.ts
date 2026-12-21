import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.57: Check Agent Files lists the notes folder's agent instruction files, hidden ones among
// them, with what their agents' docs say is wrong, and Enter asks native to open or show one. The
// page asks native, which this spec answers.

const found = {
  files: [
    { path: ".claude/agents/reviewer.md", text: "---\nname: reviewer\nmodle: opus\n---\n" },
    { path: ".cursor/rules/ts.mdc", text: "---\nglobs: src/**/*.ts\n---\n" },
    { path: "CLAUDE.md", text: "# Rules\n" },
  ],
  tooBig: [],
};

async function open(page: Page, answer: unknown = found): Promise<void> {
  await openEditorPage(page);
  await page.evaluate((given) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "readAgentFiles" && message.type !== "showAgentFile") return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      return Promise.resolve(message.type === "readAgentFiles" ? given : null);
    };
  }, answer);
  await receive(page, { type: "openDocument", id: "Notes.md", epoch: 1, text: "# Notes\n", profile: "all" });
  await page.locator(".cm-content").focus();
}

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Check Agent Files");
  await page.keyboard.press("Enter");
}

const list = (page: Page) => page.getByRole("listbox", { name: "Agent files" });
const asked = async (page: Page, type: string) => (await sent(page)).filter((m) => (m as { type: string }).type === type);

test("the list heads each file's rows with its path, a row per problem with the file's kind below, a file with none and where it applies, and the summary", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(list(page).getByRole("option")).toHaveText([
    ".claude/agents/reviewer.mddescription is missingClaude Code subagent",
    "Claude Code does not read modle in a subagentClaude Code subagent",
    ".cursor/rules/ts.mdcNo problemsCursor rule · Applies to src/**/*.ts",
    "CLAUDE.mdNo problemsClaude Code memory",
  ]);
  await expect(page.locator(".cm-outline-empty")).toHaveText("3 files, 2 problems");
  expect(await asked(page, "readAgentFiles")).toEqual([{ type: "readAgentFiles" }]);
});

test("Enter on a row asks native to open or show its file and closes the list", async ({ page }) => {
  await open(page);
  await run(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(list(page)).toHaveCount(0);
  expect(await asked(page, "showAgentFile")).toEqual([{ type: "showAgentFile", path: ".cursor/rules/ts.mdc" }]);
});

test("a folder with no agent files says so", async ({ page }) => {
  await open(page, { files: [], tooBig: [] });
  await run(page);
  await expect(page.locator(".toast")).toHaveText("No agent instruction files in this notes folder.");
});
