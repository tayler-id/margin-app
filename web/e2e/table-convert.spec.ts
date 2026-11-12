import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M19.3: Convert CSV or TSV to Table, and Convert Table to CSV. Each is run the way native runs a
// palette command, and the note's text before and after is literal. The fixtures in
// web/src/tables/fixtures/ go both ways byte for byte in csv.test.ts and table-convert.test.ts.

const csv = 'Item,Note\n"Rent, flat 2",a|b\n`code`,"first line\nsecond line"\nTyped,a <br> written out';
const table = "| Item | Note |\n| --- | --- |\n| Rent, flat 2 | a\\|b |\n| \\`code\\` | first line<br>second line |\n| Typed | a \\<br> written out |";

let opened = 0;

/** Opens `before` with the caret at its one `§`, or the selection between its two, and gives a reader of the note's text. */
async function open(page: Page, before: string, readOnly?: string): Promise<() => Promise<string>> {
  const parts = before.split("§");
  if (parts.length !== 2 && parts.length !== 3) throw new Error(`one caret or two selection ends in ${JSON.stringify(before)}`);
  const anchor = (parts[0] ?? "").length;
  const head = parts.length === 3 ? anchor + (parts[1] ?? "").length : anchor;
  const text = parts.join("");
  opened += 1;
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: `Convert ${opened}.md`, epoch: opened, text, profile: "all", selection: { anchor, head }, ...(readOnly ? { readOnly } : {}) });
  await page.locator(".cm-content").focus();
  let last = text;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

const selected = (page: Page) => page.evaluate(() => getSelection()?.toString() ?? "");
const toast = (page: Page) => page.locator(".toast");

test("Convert CSV or TSV to Table turns the lines at the caret into a table, selects its first header cell, and one ⌘Z puts the CSV back", async ({ page }) => {
  const text = await open(page, `Costs\n\n§${csv}\n\nafter`);
  await receive(page, { type: "runCommand", name: "table.fromDelimited" });
  expect(await text()).toBe(`Costs\n\n${table}\n\nafter`);
  expect(await selected(page)).toBe("Item");
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(`Costs\n\n${csv}\n\nafter`);
});

test("typing after the conversion goes into the header cell, and Tab goes on to the next", async ({ page }) => {
  const text = await open(page, "a,b\n1,2§");
  await receive(page, { type: "runCommand", name: "table.fromDelimited" });
  await page.keyboard.type("Name");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Qty");
  expect(await text()).toBe("| Name | Qty |\n| --- | --- |\n| 1 | 2 |");
});

test("tab-separated lines that are selected become a table, with a blank line from the text above and below", async ({ page }) => {
  const text = await open(page, "intro\n§Name\tQty\napples\t3\n§after");
  await receive(page, { type: "runCommand", name: "table.fromDelimited" });
  expect(await text()).toBe("intro\n\n| Name | Qty |\n| --- | --- |\n| apples | 3 |\n\nafter");
  expect(await selected(page)).toBe("Name");
});

test("Convert Table to CSV turns the table at the caret into CSV, selects it, and one ⌘Z puts the table back", async ({ page }) => {
  const before = table.replace("Rent", "Re§nt");
  const text = await open(page, `Costs\n\n${before}\n\nafter`);
  await receive(page, { type: "runCommand", name: "table.toCsv" });
  expect(await text()).toBe(`Costs\n\n${csv}\n\nafter`);
  expect(await selected(page)).toBe(csv);
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(`Costs\n\n${table}\n\nafter`);
});

test("the palette lists both conversions under csv, each title typed out runs its own command, and one after the other gives the table as Margin prints it", async ({ page }) => {
  const text = await open(page, "|Name|  Qty  |\n|:--|--:|\n|  app§les|3 |");
  const command = page.getByRole("combobox", { name: "Command" });
  await receive(page, { type: "showPalette" });
  await command.fill("csv");
  await expect(page.getByRole("dialog", { name: "Commands" }).locator(".palette-title")).toHaveText(["Convert Table to CSV", "Convert CSV or TSV to Table"]);
  // The longer title holds every word of this one, so both are listed and this one must come first.
  await command.fill("convert table to csv");
  await page.keyboard.press("Enter");
  expect(await text()).toBe("Name,Qty\napples,3");
  await receive(page, { type: "showPalette" });
  await command.fill("convert csv or tsv to table");
  await page.keyboard.press("Enter");
  expect(await text()).toBe("| Name | Qty |\n| --- | --- |\n| apples | 3 |");
});

test("text with no comma or tab in its first line stays, and a toast says what a table needs", async ({ page }) => {
  const text = await open(page, "just a sen§tence\n");
  await receive(page, { type: "runCommand", name: "table.fromDelimited" });
  await expect(toast(page)).toHaveText("Margin needs a comma or a tab in the first line to make a table.");
  expect(await text()).toBe("just a sentence\n");
});

test("CSV right under a heading converts, and the heading keeps its line", async ({ page }) => {
  const text = await open(page, "## Budget\nitem,cost\nrent§,1200\n");
  await receive(page, { type: "runCommand", name: "table.fromDelimited" });
  expect(await text()).toBe("## Budget\n| item | cost |\n| --- | --- |\n| rent | 1200 |\n");
  expect(await selected(page)).toBe("item");
});

test("in a list the conversion stays inside the caret's item", async ({ page }) => {
  const text = await open(page, "- a,1\n- b§,2\n- c,3\n");
  await receive(page, { type: "runCommand", name: "table.fromDelimited" });
  expect(await text()).toBe("- a,1\n- | b | 2 |\n  | --- | --- |\n- c,3\n");
});

test("lines that end inside a quoted field stay as they are, and a toast says to select through the closing quote", async ({ page }) => {
  const text = await open(page, 'a§,b\n"x\n\ny",z\n');
  await receive(page, { type: "runCommand", name: "table.fromDelimited" });
  await expect(toast(page)).toHaveText("A quoted field does not close in these lines. Select through its closing quote.");
  expect(await text()).toBe('a,b\n"x\n\ny",z\n');
});

test("with the caret in a table, converting to a table leaves it alone and a toast says why", async ({ page }) => {
  const text = await open(page, "| a, b | c |\n| --- | --- |\n| d§ | e |");
  await receive(page, { type: "runCommand", name: "table.fromDelimited" });
  await expect(toast(page)).toHaveText("The caret is in a table already.");
  expect(await text()).toBe("| a, b | c |\n| --- | --- |\n| d | e |");
});

test("a read-only note takes neither conversion and shows no toast", async ({ page }) => {
  const locked = await open(page, "a,b\n1,2§", "Locked in Finder");
  await receive(page, { type: "runCommand", name: "table.fromDelimited" });
  expect(await locked()).toBe("a,b\n1,2");
  const lockedTable = await open(page, "| a | b |\n| --- | --- |\n| 1§ | 2 |", "Locked in Finder");
  await receive(page, { type: "runCommand", name: "table.toCsv" });
  expect(await lockedTable()).toBe("| a | b |\n| --- | --- |\n| 1 | 2 |");
  await expect(toast(page)).toBeHidden();
});

test("in the preview a field's line end is a line break in its cell, and a br the field spelled out is text", async ({ page }) => {
  await open(page, `§${csv}`);
  await receive(page, { type: "runCommand", name: "table.fromDelimited" });
  await receive(page, { type: "setMode", mode: "split" });
  const cells = page.locator("article.preview td");
  await expect(cells).toHaveText(["Rent, flat 2", "a|b", "`code`", /first line\s*second line/, "Typed", "a <br> written out"]);
  expect(await cells.nth(3).evaluate((cell) => cell.innerHTML)).toBe("first line<br>second line");
  expect(await cells.nth(5).evaluate((cell) => cell.querySelectorAll("br").length)).toBe(0);
});
