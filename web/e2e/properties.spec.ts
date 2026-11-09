import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M28.4: the Properties sheet edits front matter through typed controls, and an edit changes that key's bytes alone.
const note = "---\n# lead comment\nstatus:   draft   # keep this\npriority: 3\ndone:\tfalse\ndue: 2026-11-07\nauthors:\n  - Ann\n  - Bo\nmeta:\n  a: 1\n---\nBody stays #work.\n";

async function openProperties(page: Page, text = note): Promise<void> {
  await page.setViewportSize({ width: 760, height: 760 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Plan.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Properties");
  await page.keyboard.press("Enter");
  await expect(sheet(page)).toBeVisible();
}

const sheet = (page: Page) => page.getByRole("dialog", { name: "Properties" });
const saved = async (page: Page): Promise<string> => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? note;

async function commit(page: Page, label: string, value: string): Promise<void> {
  const field = sheet(page).getByLabel(label, { exact: true });
  await field.fill(value);
  await field.press("Enter");
}

test("each key shows in a control of its type, and a map points at the source", async ({ page }) => {
  await openProperties(page);
  await expect(sheet(page).getByLabel("status", { exact: true })).toHaveValue("draft");
  await expect(sheet(page).getByLabel("priority", { exact: true })).toHaveValue("3");
  await expect(sheet(page).getByLabel("done", { exact: true })).not.toBeChecked();
  await expect(sheet(page).getByLabel("due", { exact: true })).toHaveValue("2026-11-07");
  await expect(sheet(page).getByLabel("authors", { exact: true })).toHaveValue("Ann, Bo");
  await expect(sheet(page).locator(".properties-row", { hasText: "meta" })).toContainText("Edit in the source");
});

test("an edit changes that key's bytes alone, comments and odd spacing included", async ({ page }) => {
  await openProperties(page);
  await commit(page, "status", "done");
  expect(await saved(page)).toBe(note.replace("status:   draft   #", "status:   done   #"));
  await sheet(page).getByLabel("done", { exact: true }).check();
  await commit(page, "priority", "4.5");
  await sheet(page).getByLabel("due", { exact: true }).fill("2026-12-01");
  await sheet(page).getByLabel("due", { exact: true }).press("Enter");
  await commit(page, "authors", "Cy, Di");
  expect(await saved(page)).toBe(
    note
      .replace("status:   draft   #", "status:   done   #")
      .replace("done:\tfalse", "done:\ttrue")
      .replace("priority: 3", "priority: 4.5")
      .replace("due: 2026-11-07", "due: 2026-12-01")
      .replace("  - Ann\n  - Bo", "  - Cy\n  - Di"),
  );
});

test("a property is added before the closing line and removed with its lines", async ({ page }) => {
  await openProperties(page);
  await sheet(page).getByLabel("New property", { exact: true }).fill("owner");
  await sheet(page).getByLabel("New value", { exact: true }).fill("Ann");
  await sheet(page).getByRole("button", { name: "Add" }).click();
  await expect(sheet(page).getByLabel("owner", { exact: true })).toHaveValue("Ann");
  await sheet(page).getByRole("button", { name: "Remove authors" }).click();
  expect(await saved(page)).toBe(note.replace("authors:\n  - Ann\n  - Bo\n", "").replace("  a: 1\n---", "  a: 1\nowner: Ann\n---"));
});

test("each edit is one undo step, even two in a row to one value", async ({ page }) => {
  await openProperties(page);
  await commit(page, "status", "done");
  // CodeMirror joins quick edits that touch, so this is what isolating each one guards.
  await commit(page, "status", "finished");
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await page.keyboard.press("Meta+z");
  expect(await saved(page)).toBe(note.replace("status:   draft   #", "status:   done   #"));
  await openProperties(page);
  await commit(page, "status", "done");
  await commit(page, "priority", "9");
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await page.keyboard.press("Meta+z");
  expect(await saved(page)).toBe(note.replace("status:   draft   #", "status:   done   #"));
  await page.keyboard.press("Meta+z");
  expect(await saved(page)).toBe(note);
});

test("Edit in Source closes the sheet and selects the front matter", async ({ page }) => {
  await openProperties(page);
  await sheet(page).getByRole("button", { name: "Edit in Source" }).click();
  await expect(sheet(page)).toHaveCount(0);
  const front = note.slice(0, note.indexOf("---\nBody"));
  expect(await page.evaluate(() => document.getSelection()?.toString().replaceAll(" ", " "))).toContain("status:   draft   # keep this");
  expect(front.length).toBeGreaterThan(0);
});

test("a note with TOML front matter is edited in the source", async ({ page }) => {
  await openProperties(page, "+++\nstatus = 'x'\n+++\nBody\n");
  await expect(sheet(page)).toContainText("This note's front matter is TOML, so its keys are edited in the source.");
  await expect(sheet(page).getByLabel("New property", { exact: true })).toHaveCount(0);
});

// A native runCommand that names an editor command runs it, so `make shot COMMAND=note.properties` can show the sheet.
test("native can open the sheet by the command's id, and an id the page does not have is refused", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 760 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Plan.md", epoch: 1, text: note, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
  expect(await receive(page, { type: "runCommand", name: "note.properties" })).toBeNull();
  await expect(sheet(page)).toBeVisible();
  await expect(receive(page, { type: "runCommand", name: "note.nothing" })).rejects.toThrow("runCommand note.nothing is not handled yet");
});
