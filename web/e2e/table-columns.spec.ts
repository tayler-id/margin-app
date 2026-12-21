import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.43: the editor lines a pipe table's columns up without a space added to the file.

const table = [
  "| Vendor | Region | Renewal |",
  "| --- | :-: | --: |",
  "| Harbour Freight Ltd | North | 2027-03-01 |",
  "| Kestrel | North \\| South Atlantic | 2026-12-15 |",
  "| Saltmarsh | Faroe | 2027 |",
].join("\n");
const bare = ["Size | Count", "--- | ---", "Extra large | 4", "S | 12"].join("\n");
const text = `# Vendors\n\n${table}\n\nBetween.\n\n${bare}\n`;
const settings = { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: false };

async function open(page: Page, hideSyntax = false, at = 0): Promise<void> {
  await page.setViewportSize({ width: 900, height: 700 });
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings: { ...settings, hideSyntax } });
  await receive(page, { type: "openDocument", id: "Vendors.md", epoch: 1, text, profile: "all", selection: { anchor: at, head: at } });
}

/** The left edge of each unescaped pipe on the line that starts with `start`, in order. */
function pipesOf(page: Page, start: string): Promise<number[]> {
  return page.evaluate((start) => {
    const line = [...document.querySelectorAll(".cm-line")].find((element) => (element.textContent ?? "").startsWith(start));
    if (!line) throw new Error(`no line starts with ${start}`);
    const xs: number[] = [];
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const value = node.nodeValue ?? "";
      for (let i = 0; i < value.length; i += 1) {
        if (value[i] !== "|" || value[i - 1] === "\\") continue;
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        xs.push(Math.round(range.getBoundingClientRect().left));
      }
    }
    return xs;
  }, start);
}

/** How far apart pipe `i` sits on two rows, for waiting until the columns have lined up. */
async function gap(page: Page, one: string, other: string, i: number): Promise<number> {
  return Math.abs(((await pipesOf(page, one))[i] ?? 0) - ((await pipesOf(page, other))[i] ?? 1e6));
}

async function expectAligned(page: Page, starts: string[]): Promise<void> {
  const rows = await Promise.all(starts.map((start) => pipesOf(page, start)));
  const first = rows[0] ?? [];
  expect(first.length).toBeGreaterThan(0);
  for (const [n, row] of rows.entries()) {
    expect(row.length, `${starts[n]} has as many pipes as the first row`).toBe(first.length);
    row.forEach((x, i) => expect(Math.abs(x - (first[i] ?? 0)), `${starts[n]} pipe ${i}`).toBeLessThanOrEqual(1));
  }
}

const tableRows = ["| Vendor", "| ---", "| Harbour", "| Kestrel", "| Saltmarsh"];
const bareRows = ["Size", "--- | ---", "Extra large", "S | 12"];

test("every pipe of a column sits at one place in every row, the delimiter row's too", async ({ page }) => {
  await open(page);
  await expect.poll(() => gap(page, "| Harbour", "| Vendor", 1)).toBeLessThanOrEqual(1);
  await expectAligned(page, tableRows);
});

test("a table without outer pipes lines up too", async ({ page }) => {
  await open(page);
  await expect.poll(() => gap(page, "Extra large", "Size", 0)).toBeLessThanOrEqual(1);
  await expectAligned(page, bareRows);
});

test("the columns line up with hidden syntax too", async ({ page }) => {
  await open(page, true);
  await expect.poll(() => gap(page, "| Harbour", "| Vendor", 1)).toBeLessThanOrEqual(1);
  await expectAligned(page, tableRows);
});

test("the file and each line's text hold the table as written", async ({ page }) => {
  await open(page);
  await expect.poll(() => gap(page, "| Harbour", "| Vendor", 1)).toBeLessThanOrEqual(1);
  expect(await receive(page, { type: "flush" })).toBeNull();
  const lines = await page.locator(".cm-line").evaluateAll((elements) => elements.map((element) => element.textContent ?? ""));
  expect(lines.filter((line) => line.includes("|"))).toEqual([...table.split("\n"), ...bare.split("\n")]);
});

test("the columns line up again after typing in a cell", async ({ page }) => {
  await open(page, false, text.indexOf("| North |") + "| North".length);
  await page.locator(".cm-content").focus();
  await page.keyboard.type(" and the Faroe Islands");
  await expect.poll(() => gap(page, "| Harbour", "| Vendor", 2)).toBeLessThanOrEqual(1);
  await expectAligned(page, tableRows);
});

test("a table at the end of a long note lines up once the parser reaches it", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await openEditorPage(page);
  const filler = Array.from({ length: 6000 }, (_, i) => `Paragraph ${i} with **bold** and \`code\` and [a link](https://example.com/${i}).\n`).join("\n");
  const long = `${filler}\n| Vendor | Region |\n| --- | --- |\n| Harbour Freight Ltd | North |\n`;
  await receive(page, { type: "openDocument", id: "Long.md", epoch: 1, text: long, profile: "all", selection: { anchor: long.length - 3, head: long.length - 3 } });
  await expect.poll(() => gap(page, "| Harbour", "| Vendor", 1), { timeout: 10000 }).toBeLessThanOrEqual(1);
  await expectAligned(page, ["| Vendor", "| ---", "| Harbour"]);
});

test("a menu placed after a table sits where it is drawn once the columns line up, so a click on it lands", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Cells.md", epoch: 1, text: "", profile: "all" });
  await page.locator(".cm-content").focus();
  await page.evaluate(() => {
    const transfer = new DataTransfer();
    transfer.setData("text/plain", "Item\tCost\nFlights\t$840\nA|B\t$5\n");
    document.querySelector(".cm-content")?.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer }));
  });
  await expect(page.locator(".cm-table-spacer").first()).toBeAttached();
  await page.locator(".cm-paste-menu").getByRole("button", { name: "Plain Text" }).click();
  await expect(page.locator('.cm-paste-menu [aria-pressed="true"]')).toHaveText("Plain Text");
});

/** Marks each drawn space on screen, so a test can tell a space kept from one drawn again. */
function markSpaces(page: Page): Promise<number> {
  return page.locator(".cm-table-spacer").evaluateAll((elements) => {
    for (const element of elements) element.setAttribute("data-kept", "");
    return elements.length;
  });
}

// M50.F1: each keystroke anywhere in a note measured every table on screen, and the widths, read
// against pipes WebKit places on whole pixels, swung by half a pixel on every measure, so each
// keystroke drew the spaces again and dispatched a second update.
test("typing in a paragraph away from a table leaves the table's drawn spaces as they are", async ({ page }) => {
  await open(page, false, text.indexOf("Between.") + "Between".length);
  await expect.poll(() => gap(page, "| Harbour", "| Vendor", 1)).toBeLessThanOrEqual(1);
  await page.waitForTimeout(300);
  expect(await markSpaces(page)).toBeGreaterThan(0);
  await page.locator(".cm-content").focus();
  await page.keyboard.type(" Then the second table", { delay: 30 });
  await page.waitForTimeout(300);
  expect(await page.locator(".cm-table-spacer:not([data-kept])").count()).toBe(0);
});

test("a measure with nothing changed draws no space again", async ({ page }) => {
  await open(page, false, text.indexOf("| North |") + "| North".length);
  await expect.poll(() => gap(page, "| Harbour", "| Vendor", 1)).toBeLessThanOrEqual(1);
  await page.locator(".cm-content").focus();
  await page.keyboard.type(" and the Faroe Islands", { delay: 30 });
  await expect.poll(() => gap(page, "| Harbour", "| Vendor", 2)).toBeLessThanOrEqual(1);
  await page.waitForTimeout(300);
  expect(await markSpaces(page)).toBeGreaterThan(0);
  // A width change of the view asks every plugin to measure again, and no column's text changed.
  await page.setViewportSize({ width: 901, height: 700 });
  await page.waitForTimeout(300);
  await page.setViewportSize({ width: 900, height: 700 });
  await page.waitForTimeout(300);
  expect(await page.locator(".cm-table-spacer:not([data-kept])").count()).toBe(0);
});
