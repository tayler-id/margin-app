import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M38.4: what each export keeps of a ```{=html} block. Export as HTML keeps a sandboxed frame whose
// script runs in a browser and fetches nothing. PDF, print, the tagged PDF, ⌥⌘C and Share's rich
// text keep the block's markup as the preview keeps raw HTML, and plain text its words.

const block = '```{=html}\n<div style="height: 300px; display: flow-root"><p id="out">waiting</p><img src="https://cdn.example.com/x.png" alt=""></div>\n<style>p { color: rgb(1, 2, 3); }</style>\n<script>document.getElementById("out").textContent = String(6 * 7)</script>\n```';
const note = `# Cards\n\n${block}\n\nAfter.\n`;

async function rendered(page: Page): Promise<{ html: string; text: string; print?: string; file?: string }> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Cards.md", epoch: 1, text: note, profile: "all" });
  return (await receive(page, { type: "renderHTML" })) as { html: string; text: string; print?: string; file?: string };
}

test("the document for rich text, PDF and print holds the block's markup as raw HTML is kept, with no script, style or frame", async ({ page }) => {
  const { html, print } = await rendered(page);
  expect(html).toContain('<div class="html-block"><div><p id="out">waiting</p>');
  expect(html).not.toContain("<script");
  expect(html).not.toContain("getElementById");
  expect(html).not.toContain("<iframe");
  expect(html).not.toContain("rgb(1, 2, 3)");
  expect(html).not.toContain("{=html}");
  expect(print).toBeUndefined();
});

test("plain text keeps the block's words without its tags, script or style", async ({ page }) => {
  const { text } = await rendered(page);
  expect(text).toBe("Cards\n\nwaiting\n\nAfter.\n");
});

test("Export as HTML holds a sandboxed frame that runs the block in a browser, sized to it, and fetches nothing", async ({ page, browser }) => {
  const { file } = await rendered(page);
  expect(file).toBeDefined();
  expect(file).toContain('sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"');
  const opened = await browser.newPage();
  const asked: string[] = [];
  opened.on("request", (request) => asked.push(request.url()));
  await opened.setContent(file ?? "");
  const frame = opened.frameLocator("iframe.html-frame");
  await expect(frame.locator("#out")).toHaveText("42");
  await expect.poll(() => opened.locator("iframe.html-frame").evaluate((node) => Math.round(node.getBoundingClientRect().height))).toBe(300);
  expect(asked.filter((url) => url.includes("cdn.example.com"))).toEqual([]);
  await opened.close();
});

test("the tagged PDF reads the block's markup as text, not its source", async ({ page }) => {
  await openEditorPage(page);
  const reply = JSON.stringify(await receive(page, { type: "taggedDocument", id: "Cards.md", text: note, css: "" }));
  expect(reply).toContain("waiting");
  expect(reply).not.toContain("getElementById");
  expect(reply).not.toContain("{=html}");
});
