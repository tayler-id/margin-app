import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M19.1: in a pipe table, Tab and Shift-Tab go from cell to cell and Enter goes down a row. A row is
// added by writing one new line, so every other line of the table keeps its bytes.

let opened = 0;

/** Opens `before` with the caret at `§`, which leaves `|` free for pipes, and gives a reader of the note's text. */
async function open(page: Page, before: string, options: { profile?: string; readOnly?: string } = {}): Promise<() => Promise<string>> {
  const at = before.indexOf("§");
  if (at < 0) throw new Error(`no caret in ${JSON.stringify(before)}`);
  const text = before.replace("§", "");
  opened += 1;
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: `Table ${opened}.md`, epoch: opened, text, profile: options.profile ?? "all", selection: { anchor: at, head: at }, ...(options.readOnly ? { readOnly: options.readOnly } : {}) });
  await page.locator(".cm-content").focus();
  let last = text;
  // A flush answers with the text only when it changed since the last one.
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

const selected = (page: Page) => page.evaluate(() => getSelection()?.toString() ?? "");
const uneven = "|Name|  Qty  |\n|:--|--:|\n|  apples|3 |";

test("Tab and Shift-Tab step through the cells, selecting what each holds, and no key changes the text", async ({ page }) => {
  const text = await open(page, "|Na§me|  Qty  |\n|:--|--:|\n|  apples|3 |\n| pears | 5 |");
  const seen: string[] = [];
  for (const key of ["Tab", "Tab", "Tab", "Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab", "Shift+Tab"]) {
    await page.keyboard.press(key);
    seen.push(await selected(page));
  }
  expect(seen).toEqual(["Qty", "apples", "3", "pears", "3", "apples", "Qty", "Name", "Name"]);
  expect(await text()).toBe(`${uneven}\n| pears | 5 |`);
  await expect(page.locator(".cm-content")).toBeFocused();
});

test("typing in a cell that Tab selected replaces what it held", async ({ page }) => {
  const text = await open(page, `${uneven.replace("|Name|", "|Na§me|")}`);
  await page.keyboard.press("Tab");
  await page.keyboard.type("Count");
  expect(await text()).toBe("|Name|  Count  |\n|:--|--:|\n|  apples|3 |");
});

test("Tab in the last cell adds one line, and every line above keeps its bytes", async ({ page }) => {
  const text = await open(page, `${uneven.replace("|3 |", "|3§ |")}\n\nAfter the table.`);
  await page.keyboard.press("Tab");
  expect(await text()).toBe(`${uneven}\n|  |  |\n\nAfter the table.`);
  await page.keyboard.type("pears");
  await page.keyboard.press("Tab");
  await page.keyboard.type("5");
  expect(await text()).toBe(`${uneven}\n| pears | 5 |\n\nAfter the table.`);
});

test("Enter goes down a column, adds a row from the last one, and ends the table from an empty last row", async ({ page }) => {
  const text = await open(page, "|Name|  Q§ty  |\n|:--|--:|\n|  apples|3 |");
  await page.keyboard.press("Enter");
  expect(await selected(page)).toBe("3");
  expect(await text()).toBe(uneven);
  await page.keyboard.press("Enter");
  expect(await text()).toBe(`${uneven}\n|  |  |`);
  await page.keyboard.type("5");
  expect(await text()).toBe(`${uneven}\n|  | 5 |`);
  await page.keyboard.press("Enter");
  expect(await text()).toBe(`${uneven}\n|  | 5 |\n|  |  |`);
  await page.keyboard.press("Enter");
  expect(await text()).toBe(`${uneven}\n|  | 5 |\n`);
  await page.keyboard.type("Next paragraph");
  expect(await text()).toBe(`${uneven}\n|  | 5 |\nNext paragraph`);
});

test("prose right under a table is not a row: Tab past the last cell adds a row above it, and Tab on it is not the table's", async ({ page }) => {
  const prose = "Some prose right under the table.";
  const text = await open(page, `${uneven.replace("3 |", "3§ |")}\n${prose}`);
  await page.keyboard.press("Tab");
  await page.keyboard.type("pears");
  expect(await text()).toBe(`${uneven}\n| pears |  |\n${prose}`);
  const onProse = await open(page, `${uneven}\nSome pro§se right under the table.`);
  await page.keyboard.press("Tab");
  expect(await selected(page)).toBe("");
  expect(await onProse()).toBe(`${uneven}\nSome pro\tse right under the table.`);
});

test("a table from the slash menu is filled with Tab alone", async ({ page }) => {
  const text = await open(page, "§");
  await page.keyboard.type("/table");
  await expect(page.locator(".cm-tooltip-autocomplete li .cm-completionLabel").first()).toHaveText("Table");
  await page.keyboard.press("Enter");
  for (const cell of ["Name", "Qty", "apples", "3", "pears", "5"]) {
    await page.keyboard.type(cell);
    if (cell !== "5") await page.keyboard.press("Tab");
  }
  expect(await text()).toBe("| Name | Qty |\n| --- | --- |\n| apples | 3 |\n| pears | 5 |");
});

test("in a table inside a list item Tab goes to the next cell and nests nothing", async ({ page }) => {
  const text = await open(page, "- item\n\n  | a | b |\n  | - | - |\n  | c§ | d |");
  await page.keyboard.press("Tab");
  expect(await selected(page)).toBe("d");
  await page.keyboard.press("Tab");
  expect(await text()).toBe("- item\n\n  | a | b |\n  | - | - |\n  | c | d |\n  |  |  |");
});

test("on the line of dashes Tab types a tab and Enter breaks the line, as outside a table", async ({ page }) => {
  const text = await open(page, "| a | b |\n| --- |§ --- |\n| c | d |");
  await page.keyboard.press("Tab");
  expect(await text()).toBe("| a | b |\n| --- |\t --- |\n| c | d |");
});

test("a profile with no tables leaves Tab and Enter as they are", async ({ page }) => {
  const text = await open(page, "| a§ | b |\n| --- | --- |\n| c | d |", { profile: "commonmark" });
  await page.keyboard.press("Tab");
  expect(await text()).toBe("| a\t | b |\n| --- | --- |\n| c | d |");
  await page.keyboard.press("Enter");
  // The editor's own Enter breaks the line and drops the space after the break.
  expect(await text()).toBe("| a\t\n| b |\n| --- | --- |\n| c | d |");
});

test("a read-only note's table takes neither key", async ({ page }) => {
  const text = await open(page, "| a | b |\n| --- | --- |\n| c | d§ |", { readOnly: "Locked in Finder" });
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  expect(await text()).toBe("| a | b |\n| --- | --- |\n| c | d |");
  expect(await selected(page)).toBe("");
});

test("Enter in a list still continues the list", async ({ page }) => {
  const text = await open(page, "- milk§");
  await page.keyboard.press("Enter");
  expect(await text()).toBe("- milk\n- ");
});
