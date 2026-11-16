import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.44: Markdown copied as text, from a page or an app that wraps it in plain paragraphs, pastes as written.

async function pasteInto(page: Page, data: { html?: string; plain: string }): Promise<string> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Paste.md", epoch: 1, text: "", profile: "all" });
  await page.locator(".cm-content").focus();
  await page.evaluate(({ html, plain }) => {
    const target = document.querySelector(".cm-content");
    if (!target) throw new Error("no editor content to paste into");
    const transfer = new DataTransfer();
    if (html !== undefined) transfer.setData("text/html", html);
    transfer.setData("text/plain", plain);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer });
    if (!event.clipboardData) Object.defineProperty(event, "clipboardData", { value: transfer });
    target.dispatchEvent(event);
  }, data);
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (!flushed) throw new Error("the paste wrote nothing");
  return flushed.text;
}

const markdown = "# Plan\n\n- milk\n- **eggs**\n\n1. Call [Ada](https://example.com)\n\n`code` and *stars*";

test("Markdown as plain text pastes as written", async ({ page }) => {
  expect(await pasteInto(page, { plain: markdown })).toBe(markdown);
});

test("Markdown a page wraps in plain paragraphs pastes as written, not escaped", async ({ page }) => {
  const html = "<p># Plan</p><p>- milk<br>- **eggs**</p><p>1. Call [Ada](https://example.com)</p><p>`code` and *stars*</p>";
  expect(await pasteInto(page, { html, plain: markdown })).toBe(markdown);
});

test("Markdown an app wraps in plain divs pastes as written", async ({ page }) => {
  const html = "<div># Plan</div><div><br></div><div>- milk</div><div>- **eggs**</div><div><br></div><div>1. Call [Ada](https://example.com)</div><div><br></div><div>`code` and *stars*</div>";
  expect(await pasteInto(page, { html, plain: markdown })).toBe(markdown);
});

test("a formatted page still pastes as Markdown made from its HTML, with its literal marks escaped", async ({ page }) => {
  const html = "<p>Use <b>bold</b> for 1. things</p><p># is a hash</p>";
  expect(await pasteInto(page, { html, plain: "Use bold for 1. things\n\n# is a hash" })).toBe("Use **bold** for 1. things\n\n\\# is a hash");
});

test("an unformatted Google Docs copy of two paragraphs pastes as written, without its bold wrapper", async ({ page }) => {
  const html = '<b style="font-weight:normal;" id="docs-internal-guid-1a2b"><p dir="ltr"><span style="font-weight:400">rename *.md</span></p><p dir="ltr"><span style="font-weight:400">- one item</span></p></b>';
  expect(await pasteInto(page, { html, plain: "rename *.md\n\n- one item" })).toBe("rename *.md\n\n- one item");
});

test("cells with Windows line ends paste as a table, and the paste menu's Plain Text gives them back with the menu still there", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  expect(await pasteInto(page, { plain: "Item\tCost\r\nFlights\t$840\r\nA|B\t$5\r\n" })).toBe("| Item | Cost |\n| --- | --- |\n| Flights | $840 |\n| A\\|B | $5 |");
  await page.locator(".cm-paste-menu").getByRole("button", { name: "Plain Text" }).click();
  await expect(page.locator(".cm-paste-menu [aria-pressed=\"true\"]")).toHaveText("Plain Text");
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  expect(flushed?.text).toBe("Item\tCost\nFlights\t$840\nA|B\t$5\n");
  expect(errors).toEqual([]);
});
