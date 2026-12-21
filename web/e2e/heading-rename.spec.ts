import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M16.8: Rename heading… sends native the note and where the caret's heading's text sits, and makes
// the edits native answers in one undo step.

async function open(page: Page, text: string, caret: number): Promise<void> {
  await receive(page, { type: "openDocument", id: "Plan.md", epoch: 1, text, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
}

const shown = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".cm-line")].map((line) => line.textContent ?? "").join("\n"));
const requests = async (page: Page) => (await sent(page)).filter((message) => (message as { type: string }).type === "renameHeading");

test("Rename heading sends the heading's text without its marks, and one ⌘Z takes back the edits native answers", async ({ page }) => {
  const text = "# Plan\n## Goals ##\nsee [[#Goals]]";
  await openEditorPage(page, { headingReplies: [{ edits: [{ from: 10, to: 15, insert: "Aims" }, { from: 26, to: 31, insert: "Aims" }] }] });
  await open(page, text, text.indexOf("oals ##"));
  await receive(page, { type: "runCommand", name: "editor.renameHeading" });
  expect(await requests(page)).toEqual([{ type: "renameHeading", id: "Plan.md", epoch: 1, text, from: 10, to: 15 }]);
  await expect.poll(() => shown(page)).toBe("# Plan\n## Aims ##\nsee [[#Aims]]");
  await page.keyboard.press("Meta+z");
  expect(await shown(page)).toBe(text);
});

test("a Setext heading sends the text above its underline, from either line", async ({ page }) => {
  const text = "Intro\n\nOur goals  \n=========\nbody";
  await openEditorPage(page);
  await open(page, text, text.indexOf("====") + 2);
  await receive(page, { type: "runCommand", name: "editor.renameHeading" });
  await open(page, text, text.indexOf("goals"));
  await receive(page, { type: "runCommand", name: "editor.renameHeading" });
  expect(await requests(page)).toEqual([
    { type: "renameHeading", id: "Plan.md", epoch: 1, text, from: 7, to: 16 },
    { type: "renameHeading", id: "Plan.md", epoch: 1, text, from: 7, to: 16 },
  ]);
});

test("off a heading nothing is sent, and no edits change nothing", async ({ page }) => {
  const text = "# Plan\nbody\n#\n";
  await openEditorPage(page);
  await open(page, text, text.indexOf("body"));
  await receive(page, { type: "runCommand", name: "editor.renameHeading" });
  await open(page, text, text.indexOf("#\n"));
  await receive(page, { type: "runCommand", name: "editor.renameHeading" });
  expect(await requests(page)).toEqual([]);
  await open(page, text, 2);
  await receive(page, { type: "runCommand", name: "editor.renameHeading" });
  expect(await requests(page)).toHaveLength(1);
  expect(await shown(page)).toBe("# Plan\nbody\n#\n");
});

test("a note that changed before native answers keeps its text", async ({ page }) => {
  const text = "# Goals\nbody";
  await openEditorPage(page, { headingReplies: [{ edits: [{ from: 2, to: 7, insert: "Aims" }] }], headingDelayMs: 400 });
  await open(page, text, 2);
  await receive(page, { type: "runCommand", name: "editor.renameHeading" });
  // A key the editor's keymap handles first, so the page holds a DOM selection to type at.
  await page.keyboard.press("End");
  await page.keyboard.type("X");
  expect(await shown(page)).toBe("# GoalsX\nbody");
  await page.waitForTimeout(600);
  expect(await shown(page)).toBe("# GoalsX\nbody");
});
