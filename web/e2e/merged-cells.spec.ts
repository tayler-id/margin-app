import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.42: a pasted table that Markdown cannot hold says so, and keeps each value in its column.

async function pasteInto(page: Page, html: string, plain: string): Promise<string> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Paste.md", epoch: 1, text: "", profile: "all" });
  await page.locator(".cm-content").focus();
  await page.evaluate(({ html, plain }) => {
    const target = document.querySelector(".cm-content");
    if (!target) throw new Error("no editor content to paste into");
    const transfer = new DataTransfer();
    transfer.setData("text/html", html);
    transfer.setData("text/plain", plain);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer });
    if (!event.clipboardData) Object.defineProperty(event, "clipboardData", { value: transfer });
    target.dispatchEvent(event);
  }, { html, plain });
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (!flushed) throw new Error("the paste wrote nothing");
  return flushed.text;
}

const toast = (page: Page) => page.locator(".toast");

test("merged cells split so each value stays in its column, and a notice says the table needs HTML", async ({ page }) => {
  const html = "<table><tr><th>Region</th><th colspan=\"2\">Q1</th><th>Total</th></tr><tr><td>North</td><td>4</td><td>5</td><td>9</td></tr><tr><td rowspan=\"2\">South</td><td>6</td><td>7</td><td>13</td></tr><tr><td>8</td><td>9</td><td>17</td></tr></table>";
  const text = await pasteInto(page, html, "Region\tQ1\tTotal\nNorth\t4\t5\t9\nSouth\t6\t7\t13\n8\t9\t17");
  expect(text).toBe(["| Region | Q1 |  | Total |", "| --- | --- | --- | --- |", "| North | 4 | 5 | 9 |", "| South | 6 | 7 | 13 |", "|  | 8 | 9 | 17 |"].join("\n"));
  await expect(toast(page)).toHaveText("This table needs HTML to keep its merged cells, so Margin split them.");
});

test("a cell's line breaks and paragraphs become <br>, and a list or code in a cell gets a notice", async ({ page }) => {
  const html = "<table><tr><th>Step</th><th>Detail</th></tr><tr><td>One</td><td><p>First line</p><p>Second line</p></td></tr><tr><td>Two</td><td>Left<br>Right</td></tr><tr><td>Three</td><td><ul><li>milk</li><li>eggs</li></ul></td></tr></table>";
  const text = await pasteInto(page, html, "Step\tDetail");
  expect(text).toBe(["| Step | Detail |", "| --- | --- |", "| One | First line<br>Second line |", "| Two | Left<br>Right |", "| Three | - milk<br>- eggs |"].join("\n"));
  await expect(toast(page)).toHaveText("This table needs HTML to keep the lists, code or tables in its cells, so Margin wrote them as lines.");
});

test("a table with merged cells and a list in a cell says both", async ({ page }) => {
  const html = "<table><tr><th colspan=\"2\">Plan</th></tr><tr><td>Buy</td><td><ol><li>milk</li></ol></td></tr></table>";
  await pasteInto(page, html, "Plan\nBuy\tmilk");
  await expect(toast(page)).toHaveText("This table needs HTML to keep its merged cells, so Margin split them. This table needs HTML to keep the lists, code or tables in its cells, so Margin wrote them as lines.");
});

test("a cell that spans rows alone gets the notice too", async ({ page }) => {
  const html = "<table><tr><th>Team</th><th>Name</th></tr><tr><td rowspan=\"2\">North</td><td>Ada</td></tr><tr><td>Bo</td></tr></table>";
  const text = await pasteInto(page, html, "Team\tName\nNorth\tAda\nBo");
  expect(text).toBe(["| Team | Name |", "| --- | --- |", "| North | Ada |", "|  | Bo |"].join("\n"));
  await expect(toast(page)).toHaveText("This table needs HTML to keep its merged cells, so Margin split them.");
});

test("a plain table pastes with no notice", async ({ page }) => {
  const html = "<table><tr><th>Size</th><th>Count</th></tr><tr><td>Small</td><td>4</td></tr></table>";
  const text = await pasteInto(page, html, "Size\tCount\nSmall\t4");
  expect(text).toBe(["| Size | Count |", "| --- | --- |", "| Small | 4 |"].join("\n"));
  await page.evaluate(() => new Promise((done) => setTimeout(done, 300)));
  await expect(toast(page)).toHaveCount(0);
});
