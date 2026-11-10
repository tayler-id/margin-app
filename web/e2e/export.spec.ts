import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

const note = [
  "# Groceries",
  "",
  "- [x] oat milk",
  "- [ ] bread",
  "",
  "Euler: $e^{i\\pi} + 1 = 0$",
  "",
  "```swift",
  "let total = 3",
  "```",
  "",
  "![shelf](../attachments/a%20b.png) and ![web](https://example.com/x.png)",
  "",
  "<script>alert(1)</script>",
  "",
  '<img src="x.png" onerror="alert(1)">',
].join("\n");

async function openNote(page: Page, id: string, text: string): Promise<void> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id, epoch: 1, text, profile: "all" });
}

test("renderHTML answers with a self-contained document: styles inline, math as MathML, code highlighted, tasks disabled, no script", async ({ page }) => {
  await openNote(page, "Journal/Café.md", note);
  const rendered = (await receive(page, { type: "renderHTML" })) as { title: string; html: string };
  expect(rendered.title).toBe("Café");
  const html = rendered.html;
  expect(html.startsWith("<!doctype html>")).toBe(true);
  expect(html).toContain("<title>Café</title>");
  expect(html).toContain("<style>");
  expect(html).toContain('<h1 id="groceries">Groceries</h1>');
  expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*disabled/);
  expect(html).toContain("<math");
  expect(html).toContain('class="shiki');
  expect(html).toContain('src="margin-file:///attachments/a%20b.png"');
  expect(html).toContain('src="https://example.com/x.png"');
  expect(html).not.toContain("<script");
  expect(html).not.toContain("onerror");
  expect(html).not.toContain("data-source-line");
});

test("the preview loads a relative image from the note's folder, and leaves remote images and paths above the notes folder alone", async ({ page }) => {
  await openNote(page, "Journal/Day.md", "![a](../attachments/a%20b.png)\n\n![b](pic.png)\n\n![c](../../outside.png)\n\n![d](https://example.com/x.png)");
  await receive(page, { type: "setMode", mode: "preview" });
  const sources = page.locator(".preview img");
  await expect(sources).toHaveCount(4);
  expect(await sources.evaluateAll((images) => images.map((image) => image.getAttribute("src")))).toEqual([
    "margin-file:///attachments/a%20b.png",
    "margin-file:///Journal/pic.png",
    "../../outside.png",
    "https://example.com/x.png",
  ]);
  // The same image block in a note in another folder points into that folder.
  await receive(page, { type: "openDocument", id: "Recipes/Bread.md", epoch: 2, text: "![a](../attachments/a%20b.png)\n\n![b](pic.png)\n\n![c](../../outside.png)\n\n![d](https://example.com/x.png)", profile: "all" });
  await expect(page.locator(".preview img").nth(1)).toHaveAttribute("src", "margin-file:///Recipes/pic.png");
});

test("an export stays black on white in dark appearance, code surface and all", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openNote(page, "Note.md", "```\nplain code\n```");
  const { html } = (await receive(page, { type: "renderHTML" })) as { html: string };
  await page.setContent(html);
  const surface = await page.locator("pre").evaluate((pre) => getComputedStyle(pre).backgroundColor);
  expect(surface).toBe("rgb(242, 242, 242)");
});

test("a note moved to another folder points its preview images there", async ({ page }) => {
  await openNote(page, "Journal/Day.md", "![a](pic.png)");
  await receive(page, { type: "setMode", mode: "preview" });
  await expect(page.locator(".preview img")).toHaveAttribute("src", "margin-file:///Journal/pic.png");
  await receive(page, { type: "noteMoved", from: "Journal/Day.md", to: "Recipes/Day.md" });
  await expect(page.locator(".preview img")).toHaveAttribute("src", "margin-file:///Recipes/pic.png");
});

// M14.16: the exports and the preview carry each calc scope's answers.
const budget = ["# Budget", "", "```calc", "rent = $1,850", "rent * 2", "```", "", "Plain words 2 + 2"].join("\n");

test("renderHTML's document holds the answers beside a calc block's lines, and its plain text writes them after a bar", async ({ page }) => {
  await openNote(page, "Budget.md", budget);
  const rendered = (await receive(page, { type: "renderHTML" })) as { html: string; text: string };
  const read = await page.evaluate((html) => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    return { rows: [...doc.querySelectorAll(".calc-row")].map((row) => row.textContent), lined: doc.querySelector("[data-source-line]") !== null };
  }, rendered.html);
  expect(read).toEqual({ rows: ["rent = $1,850$1,850", "rent * 2$3,700.00"], lined: false });
  expect(rendered.text).toBe(["# Budget", "", "```calc", "rent = $1,850", "rent * 2 | $3,700.00", "```", "", "Plain words 2 + 2"].join("\n"));
});

test("the preview shows a calc block's answers, and in a calc note each answer at the right of its line, kept up to date as the note changes", async ({ page }) => {
  await openNote(page, "Budget.md", budget);
  await receive(page, { type: "setMode", mode: "preview" });
  const answers = page.locator("article.preview .calc-answer");
  await expect(answers).toHaveText(["$1,850", "$3,700.00"]);
  const trip = ["---", "calc: true", "---", "# Trip Costs", "Airfares $420 × 2 flights", "Hotel $150 × 4 nights", "", "- Meals $65 × 4 days"].join("\n");
  await openNote(page, "Trip.md", trip);
  await receive(page, { type: "setMode", mode: "preview" });
  await expect(answers).toHaveText(["$840.00", "$600.00", "$260.00"]);
  await expect(page.locator("article.preview .calc-text")).toHaveText(["Airfares $420 × 2 flights", "Hotel $150 × 4 nights", "Meals $65 × 4 days"]);
});

test("in a calc note the exported document shows the answer of a list item that holds a nested list", async ({ page }) => {
  await openNote(page, "Nested.md", ["---", "calc: true", "---", "# Costs", "", "- Rent $1,000 × 2", "  - Fee $5 × 3", "- Food $10 × 2"].join("\n"));
  const rendered = (await receive(page, { type: "renderHTML" })) as { html: string };
  const rows = await page.evaluate((html) => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    return [...doc.querySelectorAll(".calc-row")].map((row) => [row.querySelector(".calc-text")?.textContent, row.querySelector(".calc-answer")?.textContent]);
  }, rendered.html);
  expect(rows).toEqual([
    ["Rent $1,000 × 2", "$2,000.00"],
    ["Fee $5 × 3", "$15.00"],
    ["Food $10 × 2", "$20.00"],
  ]);
});

// M15.2: native turns these documents into the rich text Share sends, and AppTests reads the same
// files, so the page must still render each note's body as the fixture holds it.
for (const name of ["share-note", "share-calc-note"]) {
  test(`renderHTML renders ${name}.md as bridge/fixtures/documents/${name}.html holds it`, async ({ page }) => {
    const fixture = (extension: string) => readFileSync(new URL(`../../bridge/fixtures/documents/${name}.${extension}`, import.meta.url), "utf8");
    await openNote(page, "Trip.md", fixture("md"));
    const rendered = (await receive(page, { type: "renderHTML" })) as { html: string };
    const body = (html: string) => html.slice(html.indexOf("<body>"));
    expect(body(rendered.html)).toBe(body(fixture("html")));
  });
}
