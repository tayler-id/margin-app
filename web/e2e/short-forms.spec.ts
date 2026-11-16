import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M39.17 in the built page: Tab after one of Margin's prose short forms puts its text in, Tab steps
// its places, one undo brings the short form back, and Short Forms Cheat Sheet lists them.

/** Opens `text` with the caret at its end and gives a reader of the note's text. */
async function openNote(page: Page, text: string): Promise<() => Promise<string>> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Short.md", epoch: 1, text, profile: "all", selection: { anchor: text.length, head: text.length } });
  await page.locator(".cm-content").focus();
  let last = text;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

test("Tab after ;table3x2 puts in the table, and Tab steps through the headings to the first cell", async ({ page }) => {
  const read = await openNote(page, "Team\n\n");
  await page.keyboard.type(";table3x2");
  await page.keyboard.press("Tab");
  expect(await read()).toBe("Team\n\n| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |");
  for (const heading of ["Name", "Email", "Role"]) {
    await page.keyboard.type(heading);
    await page.keyboard.press("Tab");
  }
  await page.keyboard.type("Ada");
  expect(await read()).toBe("Team\n\n| Name | Email | Role |\n| --- | --- | --- |\n| Ada |  |  |\n|  |  |  |");
});

test("Tab after ;task3 puts in three tasks, and one undo brings ;task3 back", async ({ page }) => {
  const read = await openNote(page, "");
  await page.keyboard.type(";task3");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Milk");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Eggs");
  expect(await read()).toBe("- [ ] Milk\n- [ ] Eggs\n- [ ] ");

  const again = await openNote(page, "");
  await page.keyboard.type(";task3");
  await page.keyboard.press("Tab");
  expect(await again()).toBe("- [ ] \n- [ ] \n- [ ] ");
  await page.keyboard.press("Meta+z");
  expect(await again()).toBe(";task3");
});

test("the Short Forms sheet opens from the palette and shows the text Tab gives", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Sheet.md", epoch: 1, text: "Words\n", profile: "all", selection: { anchor: 0, head: 0 } });
  await receive(page, { type: "runCommand", name: "editor.cheatSheetShortForms" });
  const sheet = page.getByRole("dialog", { name: "Short Forms Cheat Sheet" });
  await sheet.getByRole("searchbox", { name: "Filter" }).fill("numbered");
  const row = sheet.locator(".cheat-row").first();
  await expect(row.locator(".cheat-said")).toHaveText(";ol3");
  await expect(row.locator("pre.cheat-gives")).toHaveText("1. \n2. \n3. ");
});
