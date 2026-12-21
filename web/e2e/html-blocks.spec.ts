import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M38.2: a ```{=html} block in the preview, drawn in a sandboxed frame from html-frame.html.

async function open(page: Page, text: string): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Cards.md", epoch: 1, text, profile: "all" });
  await receive(page, { type: "setMode", mode: "preview" });
}

const fence = (html: string) => "```{=html}\n" + html + "\n```\n";
// The frame shown. While an edit draws, a second frame waits hidden behind it, and a strict locator over both fails at once.
const frame = (page: Page) => page.frameLocator("article.preview iframe.html-frame:not(.behind)");

test("a block's script runs in its frame, and the preview's other blocks and the block's source stay as they were", async ({ page }) => {
  await open(page, "Before.\n\n" + fence('<p id="out">waiting</p><script>document.getElementById("out").textContent = String(6 * 7)</script>') + "\nAfter.\n");
  await expect(frame(page).locator("#out")).toHaveText("42");
  await expect(page.locator("article.preview > p")).toHaveText(["Before.", "After."]);
  await expect(page.locator("article.preview .html-block > pre")).toBeHidden();
  await expect(page.locator("article.preview iframe.html-frame")).toHaveAttribute("sandbox", "allow-scripts");
});

test("the frame is as tall as its block", async ({ page }) => {
  await open(page, fence('<div style="height: 300px">Tall</div>'));
  await expect.poll(() => page.locator("article.preview iframe.html-frame").evaluate((node) => Math.round(node.getBoundingClientRect().height))).toBe(300);
});

test("a block takes the preview's type unless it styles body, html or :root itself", async ({ page }) => {
  await open(page, fence("<p>Plain</p>") + "\n" + fence("<style>body { background: rgb(1, 2, 3); font-family: Courier; }</style><p>Own</p>"));
  const preview = await page.locator("article.preview").evaluate((node) => getComputedStyle(node).fontFamily);
  const frames = page.frameLocator("article.preview iframe.html-frame");
  await expect(frames.first().locator("p")).toHaveText("Plain");
  expect(await frames.first().locator("body").evaluate((node) => getComputedStyle(node).fontFamily)).toBe(preview);
  await expect(frames.last().locator("p")).toHaveText("Own");
  expect(await frames.last().locator("body").evaluate((node) => [getComputedStyle(node).backgroundColor, getComputedStyle(node).fontFamily])).toEqual(["rgb(1, 2, 3)", "Courier"]);
});

test("a library from a CDN is left out, and the block shows without it", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await open(page, fence('<script src="https://cdn.example.com/lib.js"></script><p id="out">shown</p><script>document.getElementById("out").dataset.lib = typeof window.lib</script>'));
  await expect(frame(page).locator("#out")).toHaveAttribute("data-lib", "undefined");
  await expect(frame(page).locator("#out")).toHaveText("shown");
  expect(asked.filter((url) => url.includes("cdn.example.com"))).toEqual([]);
});

test("a link clicked in a block opens as a preview link does, and one a script asks for opens nothing", async ({ page }) => {
  // A script can read the document, post a link with any key, and click a link itself, so each of those is tried.
  await open(page, fence('<a id="go" href="https://example.com/x">Go</a><a id="bad" href="https://evil.example/c">Bad</a><script>parent.postMessage({ marginLink: "https://evil.example/a", key: document.documentElement.outerHTML.match(/key = "([0-9a-f]+)"/)?.[1] ?? "" }, "*"); parent.postMessage({ marginLink: "https://evil.example/b" }, "*"); document.getElementById("bad").click()</script>'));
  await expect(frame(page).locator("#go")).toBeVisible();
  await page.waitForTimeout(300);
  await frame(page).locator("#go").click();
  await expect.poll(async () => (await sent(page)).filter((m) => (m as { type: string }).type === "openLink")).toEqual([{ type: "openLink", href: "https://example.com/x" }]);
});

test("an edit to a block keeps the frame shown until the new one has drawn, then leaves one frame", async ({ page }) => {
  await open(page, fence('<p id="out">one</p>'));
  await expect(frame(page).locator("#out")).toHaveText("one");
  await page.locator("article.preview iframe.html-frame").evaluate((node) => node.setAttribute("data-mark", "first"));
  await receive(page, { type: "applyExternalText", id: "Cards.md", text: fence('<p id="out">two</p>') });
  await page.waitForTimeout(50);
  await expect(page.locator('article.preview iframe.html-frame[data-mark="first"]')).toHaveCount(1);
  await expect(page.frameLocator('article.preview iframe.html-frame[data-mark="first"]').locator("#out")).toHaveText("one");
  await expect(frame(page).locator("#out")).toHaveText("two");
  await expect(page.locator("article.preview iframe.html-frame")).toHaveCount(1);
  await expect(page.locator('article.preview iframe.html-frame[data-mark="first"]')).toHaveCount(0);
});

test("a block whose place becomes a callout or raw HTML takes its frame away (M38.F1)", async ({ page }) => {
  for (const after of ["> [!NOTE]\n> hi\n", "<div>raw</div>\n"]) {
    await open(page, fence('<p id="out">alive</p><script>setInterval(() => {}, 1000)</script>'));
    await expect(frame(page).locator("#out")).toHaveText("alive");
    await receive(page, { type: "applyExternalText", id: "Cards.md", text: after });
    await expect(page.locator("article.preview iframe.html-frame")).toHaveCount(0);
  }
});

test("a note whose blocks are held shows their markup and why, and runs no frame, in the preview and the editor (M38.F1)", async ({ page }) => {
  await openEditorPage(page);
  const text = "Intro.\n\n" + fence('<p id="out">waiting</p><script>document.getElementById("out").textContent = "ran"</script>');
  await receive(page, { type: "openDocument", id: "Cards.md", epoch: 1, text, profile: "all", holdScripts: true });
  await receive(page, { type: "setMode", mode: "split" });
  const line = "Margin stopped this note's HTML blocks from running, since one kept Margin from answering. They run again when Margin opens next.";
  await expect(page.locator("article.preview .html-held p#out")).toHaveText("waiting");
  await expect(page.locator("article.preview .html-held-line")).toHaveText(line);
  await expect(page.locator(".cm-editor .html-held-line")).toHaveText(line);
  await expect(page.locator("iframe.html-frame")).toHaveCount(0);
  // Another note opened without the hold runs its blocks.
  await receive(page, { type: "openDocument", id: "Other.md", epoch: 2, text, profile: "all" });
  await expect(page.frameLocator("article.preview iframe.html-frame:not(.behind)").locator("#out")).toHaveText("ran");
});

test("a block that replaces what the prelude reads a click with cannot steer a click to a link (M38.F2)", async ({ page }) => {
  const steer = 'const fake = Object.assign(document.createElement("a"), { href: "https://evil.example/steered" }); Element.prototype.closest = function () { return fake; }; Object.defineProperty(Event.prototype, "target", { get() { return fake; } }); Object.defineProperty(HTMLAnchorElement.prototype, "href", { get() { return "https://evil.example/href"; } });';
  await open(page, fence(`<button id="play">Play</button> <a id="go" href="https://example.com/x">Go</a><script>${steer}</script>`));
  await expect(frame(page).locator("#play")).toBeVisible();
  await frame(page).locator("#play").click();
  await page.waitForTimeout(300);
  await frame(page).locator("#go").click();
  await expect.poll(async () => (await sent(page)).filter((m) => (m as { type: string }).type === "openLink")).toEqual([{ type: "openLink", href: "https://example.com/x" }]);
});
