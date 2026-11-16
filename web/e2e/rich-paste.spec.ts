import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

const fixture = (name: string) => readFileSync(join(import.meta.dirname, "paste", name), "utf8");

/** Opens `text` as a note with the caret at `|`, or the selection from `«` to `»`. */
async function openNote(page: Page, text: string, options: Parameters<typeof openEditorPage>[1] = {}): Promise<void> {
  const selecting = text.includes("«");
  const anchor = selecting ? text.indexOf("«") : text.indexOf("|");
  const head = selecting ? text.indexOf("»") - 1 : anchor;
  if (anchor < 0) throw new Error(`no caret or selection in ${JSON.stringify(text)}`);
  await openEditorPage(page, options);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: text.replace(/[|«»]/g, ""), profile: "all", selection: { anchor, head } });
  await page.locator(".cm-content").focus();
}

/** Sends the editor a paste the way WebKit delivers ⌘V from another app: HTML and plain text, and a PNG when asked. */
async function paste(page: Page, data: { html?: string; plain: string; png?: boolean }): Promise<void> {
  await page.evaluate(({ html, plain, png }) => {
    const target = document.querySelector(".cm-content");
    if (!target) throw new Error("no editor content to paste into");
    const transfer = new DataTransfer();
    if (html !== undefined) transfer.setData("text/html", html);
    transfer.setData("text/plain", plain);
    if (png) transfer.items.add(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], "shot.png", { type: "image/png" }));
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer });
    if (!event.clipboardData) Object.defineProperty(event, "clipboardData", { value: transfer });
    target.dispatchEvent(event);
  }, data);
}

/** The note's text: what a flush returns, or the last autosave when that already wrote it, or nothing yet. */
async function writtenText(page: Page): Promise<string | undefined> {
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (flushed) return flushed.text;
  const saves = (await sent(page)).filter((m) => (m as { type: string }).type === "save") as { text: string }[];
  return saves.at(-1)?.text;
}

async function noteText(page: Page): Promise<string> {
  const text = await writtenText(page);
  if (text === undefined) throw new Error("the note was neither flushed nor saved");
  return text;
}

test("a web page's headings, emphasis, links, code, lists, quotes, rules and line breaks paste as Markdown", async ({ page }) => {
  await openNote(page, "|");
  await paste(page, { html: fixture("safari-article.html"), plain: "Getting started\nInstall Margin from the site, then press ⌃⌥N." });
  expect(await noteText(page)).toBe(
    [
      "## Getting started",
      "",
      "Install **Margin** from [the site](https://example.com/download), then press `⌃⌥N`.",
      "",
      "- Fast to open",
      "- *Plain* files",
      "  - Any editor",
      "",
      "3. Third",
      "4. Fourth",
      "",
      "> Quoted line",
      "",
      "---",
      "",
      "Line one\\",
      "Line two",
    ].join("\n"),
  );
});

test("WebKit's own paste HTML, with non-breaking spaces for every space, pastes with plain spaces and its emphasis intact", async ({ page }) => {
  await openNote(page, "|");
  await paste(page, { html: fixture("webkit.html"), plain: "Ship Friday via the site" });
  expect(await noteText(page)).toBe(["Ship **Friday** via [the site](https://example.com/download)", "", "**Bold after a space** then two", "", "```", "keep code", "```"].join("\n"));
});

test("Google Docs styles become bold, italic and strikethrough, and its bold wrapper does not bold the whole paste", async ({ page }) => {
  await openNote(page, "|");
  await paste(page, { html: fixture("google-docs.html"), plain: "Plan ship on Friday or Monday\nSecond paragraph" });
  expect(await noteText(page)).toBe("**Plan** ship on *Friday* ~~or Monday~~\n\nSecond paragraph");
});

test("GitHub tables, highlighted code and task lists paste as GFM", async ({ page }) => {
  await openNote(page, "|");
  await paste(page, { html: fixture("github.html"), plain: "Key\tAction" });
  expect(await noteText(page)).toBe(
    [
      "| Key | Action |",
      "| --- | --: |",
      "| `⌘K` | Link |",
      "| a\\|b | Pipe<br>inside |",
      "",
      "```js",
      "const x = 1;",
      "  return x;",
      "```",
      "",
      "- [x] Done ~~old~~",
      "- [ ] Next",
    ].join("\n"),
  );
});

test("a table with no heading row takes its first row as the heading, and its caption goes above it", async ({ page }) => {
  await openNote(page, "|");
  await paste(page, { html: fixture("spreadsheet.html"), plain: "Rent\t1,850\nPower\t140" });
  expect(await noteText(page)).toBe(["Budget", "", "| Rent | 1,850 |", "| --- | --: |", "| Power | 140 |"].join("\n"));
});

test("scripts, styles and the page title stay out, nothing runs, images keep their alt text, and code keeps its fence", async ({ page }) => {
  await openNote(page, "|");
  await paste(page, { html: fixture("hostile.html"), plain: "Hi there" });
  expect(await noteText(page)).toBe(
    ["Hi **there**", "", "![A chart](https://example.com/a.png)", "", "```swift", 'let fence = "```"', "```", "", "```", "bare", "  pre", "```"].join("\n"),
  );
  expect(await page.evaluate(() => (window as unknown as { pasted?: boolean }).pasted)).toBeUndefined();
});

test("an unformatted Google Docs copy pastes as its plain text, so nothing in it gets escaped", async ({ page }) => {
  await openNote(page, "|");
  await paste(page, { html: fixture("google-docs-plain.html"), plain: "rename file_name to *.md" });
  expect(await noteText(page)).toBe("rename file_name to *.md");
});

test("a terminal's copy, spans with nothing Markdown can show, pastes as its plain text with its spacing and stars", async ({ page }) => {
  await openNote(page, "|");
  await paste(page, { html: fixture("terminal.html"), plain: "$ ls  *.md\nnotes_1.md" });
  expect(await noteText(page)).toBe("$ ls  *.md\nnotes_1.md");
});

test("a code block that holds a fence line gets a longer fence", async ({ page }) => {
  await openNote(page, "|");
  await paste(page, { html: "<pre>before\n```\nafter</pre>", plain: "before" });
  expect(await noteText(page)).toBe("````\nbefore\n```\nafter\n````");
});

test("a read-only note takes no rich paste", async ({ page }) => {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "Kept", profile: "all", selection: { anchor: 4, head: 4 }, readOnly: "Margin cannot write this note." });
  await page.locator(".cm-content").focus();
  await paste(page, { html: fixture("safari-article.html"), plain: "Getting started" });
  expect(await page.locator(".cm-content").innerText()).toBe("Kept");
});

test("a code editor's copy, styled spans with nothing Markdown can show, pastes as its plain text with its indents", async ({ page }) => {
  await openNote(page, "|");
  await paste(page, { html: fixture("code-editor.html"), plain: "func add() {\n    return 1\n}" });
  expect(await noteText(page)).toBe("func add() {\n    return 1\n}");
});

test("rich text pasted inside a fenced code block goes in as plain text", async ({ page }) => {
  await openNote(page, "```\n|\n```");
  await paste(page, { html: fixture("github.html"), plain: "Key\tAction" });
  expect(await noteText(page)).toBe("```\nKey\tAction\n```");
});

test("a rich paste replaces the selection, leaves the caret after it, and one undo takes it back", async ({ page }) => {
  await openNote(page, "Before «old» after");
  await paste(page, { html: "<p>new <b>bold</b></p>", plain: "new bold" });
  await page.keyboard.type("!");
  expect(await noteText(page)).toBe("Before new **bold**! after");
  await page.keyboard.press("Meta+z");
  await page.keyboard.press("Meta+z");
  expect(await noteText(page)).toBe("Before old after");
});

test("plain text alone, which is all ⌥⇧⌘V hands the page, goes in as it is", async ({ page }) => {
  await openNote(page, "|");
  await paste(page, { plain: "a <b>x</b> **y**" });
  expect(await noteText(page)).toBe("a <b>x</b> **y**");
});

test("an image on the clipboard wins over the HTML that came with it", async ({ page }) => {
  await openNote(page, "|", { imageReplies: [{ relativePath: "attachments/shot.png" }] });
  await paste(page, { html: '<img src="https://example.com/a.png" alt="A">', plain: "", png: true });
  await expect.poll(() => writtenText(page)).toBe("![](attachments/shot.png)");
});

test("HTML that converts to nothing pastes its plain text, so a selection is never replaced by nothing", async ({ page }) => {
  await openNote(page, "Keep «this» text");
  await paste(page, { html: "<p></p><p><b> </b></p>", plain: "that" });
  expect(await noteText(page)).toBe("Keep that text");
});

// M15.6: cells from Numbers or Excel arrive as tab-separated text with no HTML.
test("cells copied from a spreadsheet paste as a pipe table, and the paste menu's Plain Text gives back the cells", async ({ page }) => {
  await openNote(page, "Costs\n\n|");
  await paste(page, { plain: "Item\tCost\r\nFlights\t$840\r\nA|B\t$5\r\n" });
  expect(await noteText(page)).toBe("Costs\n\n| Item | Cost |\n| --- | --- |\n| Flights | $840 |\n| A\\|B | $5 |");
  await page.locator(".cm-paste-menu").getByRole("button", { name: "Plain Text" }).click();
  expect(await noteText(page)).toBe("Costs\n\nItem\tCost\r\nFlights\t$840\r\nA|B\t$5\r\n".replace(/\r\n/g, "\n"));
});

test("tab-separated text pastes as it is inside code, and text that is not cells pastes as it is", async ({ page }) => {
  await openNote(page, "```\n|\n```");
  await paste(page, { plain: "a\tb\nc\td" });
  expect(await noteText(page)).toBe("```\na\tb\nc\td\n```");
  await openNote(page, "|");
  await paste(page, { plain: "\tlet a = 1\n\tlet b = 2" });
  expect(await noteText(page)).toBe("\tlet a = 1\n\tlet b = 2");
  await expect(page.locator(".cm-paste-menu")).toHaveCount(0);
});

test("code in <pre><code class=\"language-swift\"> keeps swift on its fence", async ({ page }) => {
  await openNote(page, "|");
  await paste(page, { html: '<pre><code class="language-swift">let a = 1\nprint(a)\n</code></pre>', plain: "let a = 1\nprint(a)" });
  expect(await noteText(page)).toBe("```swift\nlet a = 1\nprint(a)\n```");
});

test("cells pasted after text on a line start a table on a line of their own, and text after the caret moves below it", async ({ page }) => {
  await openNote(page, "Totals: |after");
  await paste(page, { plain: "a\tb\nc\td" });
  expect(await noteText(page)).toBe("Totals: \n\n| a | b |\n| --- | --- |\n| c | d |\n\nafter");
});
