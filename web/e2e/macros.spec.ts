import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M32.6 in the built page: Record Macro keeps the commands run from the palette until Stop
// Recording, native keeps them, and the macro runs them again on another note as one undo step.

const noteText = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".cm-line")].map((node) => node.textContent).join("\n"));

async function palette(page: Page, title: string): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill(title);
  await expect(page.getByRole("option", { name: new RegExp(`^${title}`) }).first()).toBeVisible();
  await page.keyboard.press("Enter");
}

test("three commands recorded from the palette replay on another note, and one undo takes them back", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "First.md", epoch: 1, text: "word\n\nnext", profile: "all", selection: { anchor: 0, head: 0 } });
  await palette(page, "Record Macro");
  await expect(page.locator(".toast")).toHaveText("Recording a macro. Run Stop Recording to keep it.");
  // A list item moves only within its list, so the paragraph moves before it becomes a task.
  await palette(page, "Move block down");
  await palette(page, "Task item");
  await palette(page, "Toggle the checkbox");
  expect(await noteText(page)).toBe("next\n\n- [x] word");
  await palette(page, "Stop Recording");
  await expect(page.locator(".toast")).toHaveText("Saved the macro Tidy.");
  const asked = (await sent(page)).filter((message) => (message as { type: string }).type === "saveMacro");
  expect(asked).toEqual([{ type: "saveMacro", commands: ["editor.moveBlockDown", "editor.taskItem", "editor.toggleCheckbox"] }]);

  await receive(page, { type: "macros", list: [{ name: "Tidy", commands: ["editor.moveBlockDown", "editor.taskItem", "editor.toggleCheckbox"] }] });
  await receive(page, { type: "openDocument", id: "Second.md", epoch: 2, text: "alpha\n\nbeta", profile: "all", selection: { anchor: 0, head: 0 } });
  await palette(page, "Tidy");
  expect(await noteText(page)).toBe("beta\n\n- [x] alpha");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+z");
  expect(await noteText(page)).toBe("alpha\n\nbeta");
});

test("a macro stops at the first command that does nothing here and says which", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "macros", list: [{ name: "Tidy", commands: ["editor.taskItem", "editor.moveBlockDown", "editor.toggleCheckbox"] }] });
  await receive(page, { type: "openDocument", id: "Only.md", epoch: 1, text: "alone", profile: "all", selection: { anchor: 0, head: 0 } });
  await palette(page, "Tidy");
  await expect(page.locator(".toast")).toHaveText("Tidy stopped at Move block down, which did nothing here.");
  expect(await noteText(page)).toBe("- [ ] alone");
});

test("Stop Recording with nothing recorded, or with no recording, keeps nothing and says so", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Only.md", epoch: 1, text: "alone", profile: "all" });
  await palette(page, "Stop Recording");
  await expect(page.locator(".toast")).toHaveText("No macro is being recorded.");
  await palette(page, "Record Macro");
  await palette(page, "Stop Recording");
  await expect(page.locator(".toast")).toHaveText("Nothing was recorded.");
  expect((await sent(page)).filter((message) => (message as { type: string }).type === "saveMacro")).toEqual([]);
});

test("a plugin's command run while recording is left out of the macro, and the saved toast says so", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Only.md", epoch: 1, text: "alone", profile: "all", selection: { anchor: 0, head: 0 } });
  await palette(page, "Record Macro");
  await palette(page, "Task item");
  await receive(page, { type: "runCommand", name: "plugin.probe.shout" });
  await palette(page, "Stop Recording");
  await expect(page.locator(".toast")).toHaveText("Saved the macro Tidy. It leaves out plugin.probe.shout, which answers later.");
  expect((await sent(page)).filter((message) => (message as { type: string }).type === "saveMacro")).toEqual([{ type: "saveMacro", commands: ["editor.taskItem"] }]);
});

test("a macro that holds a plugin's command stops there and says why", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "macros", list: [{ name: "Tidy", commands: ["editor.taskItem", "plugin.probe.shout", "editor.toggleCheckbox"] }] });
  await receive(page, { type: "openDocument", id: "Only.md", epoch: 1, text: "alone", profile: "all", selection: { anchor: 0, head: 0 } });
  await palette(page, "Tidy");
  await expect(page.locator(".toast")).toHaveText("Tidy stopped at plugin.probe.shout, which answers later, so no macro runs it.");
  expect(await noteText(page)).toBe("- [ ] alone");
});
