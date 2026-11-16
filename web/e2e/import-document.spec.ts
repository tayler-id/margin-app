import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.10: native reads a document and sends its HTML. The page answers with Markdown, by the
// converter rich paste uses, and a count of what the HTML held that Markdown cannot.

const convert = (page: Page, html: string): Promise<unknown> => receive(page, { type: "convertDocument", html });
const fixture = (path: string): unknown => JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "bridge", "fixtures", path), "utf8"));

test("the plain HTML native writes for a rich document becomes Markdown with nothing counted", async ({ page }) => {
  await openEditorPage(page);
  const html =
    '<h1>Trip plan</h1>\n<p>Plain <b>bold</b>, <i>italic</i>, <s>struck</s>, <code>code</code> and <a href="https://example.com/ferry">the ferry</a>.</p>\n' +
    "<ul>\n<li>Passports</li>\n<li>Tickets\n<ul>\n<li>Return</li>\n</ul>\n</li>\n</ul>\n<ol>\n<li>First</li>\n<li>Second</li>\n</ol>\n" +
    "<table>\n<tr><td>Day</td><td>Place</td></tr>\n<tr><td>1</td><td>Leith<br>Harbour</td></tr>\n</table>\n" +
    '<pre>let a = 1 &lt; 2\n  let b = 2</pre>\n<p>See <img src="margin-import:0" alt=""> here.</p>\n';
  expect(await convert(page, html)).toEqual({
    markdown:
      "# Trip plan\n\nPlain **bold**, *italic*, ~~struck~~, `code` and [the ferry](https://example.com/ferry).\n\n" +
      "- Passports\n- Tickets\n  - Return\n\n1. First\n2. Second\n\n" +
      "| Day | Place |\n| --- | --- |\n| 1 | Leith<br>Harbour |\n\n" +
      "```\nlet a = 1 < 2\n  let b = 2\n```\n\nSee ![](margin-import:0) here.",
    losses: [],
  });
});

test("what an HTML file holds that Markdown cannot is counted by kind, in native's order", async ({ page }) => {
  await openEditorPage(page);
  const html =
    '<p style="color: red">Red</p><p><font color="#00f">blue</font> <mark>marked</mark> <span style="background-color: yellow">bright</span></p>' +
    '<p><u>under</u> and <span style="text-decoration: underline">more</span> and <a href="https://example.com" style="text-decoration: underline">a link</a></p>' +
    '<p>x<sup>2</sup> and H<sub>2</sub>O</p><p align="center">Mid</p><p style="text-align: right">Right</p>' +
    '<table><tr><td colspan="2" style="text-align: center">Wide</td></tr><tr><td rowspan="1">a</td><td>b</td></tr></table>' +
    '<p><img src="pic.png" alt="A pic"></p><iframe src="https://example.com"></iframe><video></video><svg></svg><form><input></form>';
  expect(((await convert(page, html)) as { losses: unknown }).losses).toEqual([
    { kind: "color", places: 2 },
    { kind: "highlight", places: 2 },
    { kind: "underline", places: 2 },
    { kind: "raised", places: 2 },
    { kind: "alignment", places: 2 },
    { kind: "mergedCells", places: 1 },
    { kind: "embedded", places: 4 },
    { kind: "images", places: 1 },
  ]);
});

test("an image native kept is not counted, and one the file only points at is", async ({ page }) => {
  await openEditorPage(page);
  expect(await convert(page, '<p>a <img src="margin-import:3" alt=""> b <img src="https://example.com/p.png" alt="p"></p>')).toEqual({
    markdown: "a ![](margin-import:3) b ![p](https://example.com/p.png)",
    losses: [{ kind: "images", places: 1 }],
  });
});

test("HTML with no markup Markdown can show gives its words, and a script or a style sheet gives nothing", async ({ page }) => {
  await openEditorPage(page);
  expect(await convert(page, "<div>Just words</div>")).toEqual({ markdown: "Just words", losses: [] });
  // A document of plain blocks keeps them apart, which a paste's plain text would do for it and an import has none of.
  expect(await convert(page, "<div>Just words.</div><div>And more.</div><div><br></div><div>  A third,<br>on two lines.</div><div>Ends in a break<br> </div><div><b>Bold ends in one<br></b></div><div>A break<br><b>before bold</b></div>")).toEqual({
    markdown: "Just words.\n\nAnd more.\n\nA third,\\\non two lines.\n\nEnds in a break\n\n**Bold ends in one**\n\nA break\\\n**before bold**",
    losses: [],
  });
  // A copy from a code editor is plain text to a paste. A document is still converted.
  expect(await convert(page, '<div style="white-space: pre">let a = 1;</div><div style="white-space: pre">let b = 2;</div>')).toEqual({ markdown: "let a = 1;\n\nlet b = 2;", losses: [] });
  expect(await convert(page, "<p>one</p><script>window.ran = 1</script><style>p { color: red }</style><p>two</p>")).toEqual({ markdown: "one\n\ntwo", losses: [] });
  expect(await convert(page, "<div>Words<script>window.ran = 1</script><style>p { color: red }</style></div>")).toEqual({ markdown: "Words", losses: [] });
  expect(await convert(page, "")).toEqual({ markdown: "", losses: [] });
  // Nothing in a document runs.
  expect(await page.evaluate(() => (window as unknown as { ran?: number }).ran)).toBeUndefined();
});

test("the page answers the bridge's fixture request with the fixture reply", async ({ page }) => {
  await openEditorPage(page);
  expect(await receive(page, fixture("native-to-web/convertDocument.json"))).toEqual(fixture("replies/convertDocument.json"));
});
