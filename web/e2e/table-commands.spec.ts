import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M19.2: the table commands. Each is run the way native runs a palette or menu command, and the
// note's text before and after is literal. A row command moves whole lines, so the rows it did not
// name keep their uneven spacing. A column command rewrites every row.

const top = "|Name|  Qty  |\n|:--|--:|\n";
const apples = "|  apples|3 |";
const pears = "| pears | 5 |";
const inApples = `${top}|  app§les|3 |\n${pears}`;
const inThree = `${top}|  apples|3§ |\n${pears}`;
const inFive = `${top}${apples}\n| pears | 5§ |`;
const unsorted = "| Item | Cost |\n| --- | --- |\n|b|  2 |\n| a | 10§ |\n|  c  |9|";

let opened = 0;

/** Opens `before` with the caret at `§` and gives a reader of the note's text. */
async function open(page: Page, before: string, readOnly?: string): Promise<() => Promise<string>> {
  const at = before.indexOf("§");
  if (at < 0) throw new Error(`no caret in ${JSON.stringify(before)}`);
  const text = before.replace("§", "");
  opened += 1;
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: `Table ${opened}.md`, epoch: opened, text, profile: "all", selection: { anchor: at, head: at }, ...(readOnly ? { readOnly } : {}) });
  await page.locator(".cm-content").focus();
  let last = text;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

const selected = (page: Page) => page.evaluate(() => getSelection()?.toString() ?? "");

/** The command, the note before with the caret at §, the note after, and what is selected after. */
const cases: readonly (readonly [string, string, string, string])[] = [
  ["table.insertRowAbove", inApples, `${top}|  |  |\n${apples}\n${pears}`, ""],
  ["table.insertRowBelow", inApples, `${top}${apples}\n|  |  |\n${pears}`, ""],
  ["table.deleteRow", inApples, `${top}${pears}`, "pears"],
  ["table.duplicateRow", inApples, `${top}${apples}\n${apples}\n${pears}`, "apples"],
  ["table.moveRowUp", inFive, `${top}${pears}\n${apples}`, "5"],
  ["table.moveRowDown", inApples, `${top}${pears}\n${apples}`, "apples"],
  ["table.insertColumnLeft", inApples, "|  | Name | Qty |\n| --- | :--- | ---: |\n|  | apples | 3 |\n|  | pears | 5 |", ""],
  ["table.insertColumnRight", inApples, "| Name |  | Qty |\n| :--- | --- | ---: |\n| apples |  | 3 |\n| pears |  | 5 |", ""],
  ["table.deleteColumn", inApples, "| Qty |\n| ---: |\n| 3 |\n| 5 |", "3"],
  ["table.duplicateColumn", inThree, "| Name | Qty | Qty |\n| :--- | ---: | ---: |\n| apples | 3 | 3 |\n| pears | 5 | 5 |", "3"],
  ["table.moveColumnLeft", inThree, "| Qty | Name |\n| ---: | :--- |\n| 3 | apples |\n| 5 | pears |", "3"],
  ["table.moveColumnRight", inApples, "| Qty | Name |\n| ---: | :--- |\n| 3 | apples |\n| 5 | pears |", "apples"],
  ["table.alignLeft", inThree, `|Name|  Qty  |\n| :--- | :--- |\n${apples}\n${pears}`, "3"],
  ["table.alignCenter", inThree, `|Name|  Qty  |\n| :--- | :---: |\n${apples}\n${pears}`, "3"],
  ["table.alignRight", inApples, `|Name|  Qty  |\n| ---: | ---: |\n${apples}\n${pears}`, "apples"],
  ["table.alignNone", inApples, `|Name|  Qty  |\n| --- | ---: |\n${apples}\n${pears}`, "apples"],
  ["table.sortAscending", unsorted, "| Item | Cost |\n| --- | --- |\n|b|  2 |\n|  c  |9|\n| a | 10 |", "10"],
  ["table.sortDescending", unsorted, "| Item | Cost |\n| --- | --- |\n| a | 10 |\n|  c  |9|\n|b|  2 |", "10"],
];

for (const [name, before, after, selection] of cases) {
  test(`${name} turns the table into its literal result, and one ⌘Z puts it back`, async ({ page }) => {
    const text = await open(page, before);
    await receive(page, { type: "runCommand", name });
    expect(await text()).toBe(after);
    expect(await selected(page)).toBe(selection);
    await page.keyboard.press("Meta+z");
    expect(await text()).toBe(before.replace("§", ""));
  });
}

test("the caret lands in the new row's cell, where typing goes next", async ({ page }) => {
  const text = await open(page, inApples);
  await receive(page, { type: "runCommand", name: "table.insertRowBelow" });
  await page.keyboard.type("plums");
  await page.keyboard.press("Tab");
  await page.keyboard.type("7");
  expect(await text()).toBe(`${top}${apples}\n| plums | 7 |\n${pears}`);
});

test("the palette lists the table commands by the word table, and runs the one chosen", async ({ page }) => {
  const text = await open(page, inApples);
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("table row");
  await expect(page.getByRole("dialog", { name: "Commands" }).locator(".palette-title")).toHaveText(["Add Table Row Above", "Add Table Row Below", "Delete Table Row", "Duplicate Table Row", "Move Table Row Up", "Move Table Row Down"]);
  await page.getByRole("combobox", { name: "Command" }).fill("duplicate table row");
  await page.keyboard.press("Enter");
  expect(await text()).toBe(`${top}${apples}\n${apples}\n${pears}`);
});

test("prose right under a table keeps its bytes through Delete Table Column and a sort, and one ⌘Z each puts the table back", async ({ page }) => {
  const prose = "Some prose right under the table.";
  const text = await open(page, `${inApples}\n${prose}`);
  await receive(page, { type: "runCommand", name: "table.deleteColumn" });
  expect(await text()).toBe(`| Qty |\n| ---: |\n| 3 |\n| 5 |\n${prose}`);
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(`${inApples.replace("§", "")}\n${prose}`);
  await receive(page, { type: "runCommand", name: "table.sortDescending" });
  expect(await text()).toBe(`${top}${pears}\n${apples}\n${prose}`);
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(`${inApples.replace("§", "")}\n${prose}`);
});

test("outside a table a table command changes nothing", async ({ page }) => {
  const text = await open(page, "plain§ words\n");
  for (const [name] of cases) await receive(page, { type: "runCommand", name });
  expect(await text()).toBe("plain words\n");
});

test("a read-only note's table takes no command", async ({ page }) => {
  const text = await open(page, inApples, "Locked in Finder");
  for (const [name] of cases) await receive(page, { type: "runCommand", name });
  expect(await text()).toBe(inApples.replace("§", ""));
});
