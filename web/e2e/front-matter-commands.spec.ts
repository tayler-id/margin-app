import { expect, test } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// The palette's front matter commands in the built page: Turn On Math for This Note writes calc: true
// into a note with none and its lines show answers, Turn Off takes the key out again, and Add Front
// Matter writes an empty block above the text with the caret inside it.

const text = "# Pancakes\n\n1 1/2 cups * 2\n";

test("Turn On Math writes calc: true at the top and the note's lines answer, and Turn Off takes it out", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Pancakes.md", epoch: 1, text, profile: "all", selection: { anchor: 0, head: 0 } });
  await receive(page, { type: "runCommand", name: "editor.mathOn" });
  await expect(page.locator(".cm-content")).toContainText("calc: true");
  await expect(page.locator(".cm-answer").first()).toHaveText("3 cup");
  await receive(page, { type: "runCommand", name: "editor.mathOff" });
  await expect(page.locator(".cm-content")).not.toContainText("calc: true");
  await expect(page.locator(".cm-answer")).toHaveCount(0);
});

test("Add Front Matter writes the block above the text and puts the caret inside it", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Pancakes.md", epoch: 1, text, profile: "all", selection: { anchor: text.length, head: text.length } });
  await receive(page, { type: "runCommand", name: "editor.addFrontMatter" });
  await page.keyboard.type("calc: true");
  await expect(page.locator(".cm-answer").first()).toHaveText("3 cup");
});
