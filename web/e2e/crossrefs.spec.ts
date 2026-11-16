import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.15: a labeled figure or equation is numbered in the preview and in what is exported, and
// @label in the text is a link that reads its number and goes to it.

const filler = Array.from({ length: 30 }, (_, index) => `Filler line ${index + 1}.`).join("\n\n");
const note = [
  "# Harbour",
  "",
  "As @fig:dot shows and @eq:energy says, see @fig-line, and @fig:nowhere.",
  "",
  '![A dot](img/a.png "The dot"){#fig:dot}',
  "",
  "$$ E = mc^2 $$ {#eq:energy}",
  "",
  filler,
  "",
  "![A line](img/b.png){#fig-line}",
  "",
  // Enough below the last figure that it can come to the top.
  filler,
  "",
].join("\n");

async function open(page: Page, text: string, profile = "all"): Promise<void> {
  await page.setViewportSize({ width: 760, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Harbour.md", epoch: 1, text, profile, selection: { anchor: 0, head: 0 } });
  await page.locator(".cm-line").first().waitFor();
  await receive(page, { type: "setMode", mode: "preview" });
}

const preview = (page: Page) => page.locator("article.preview");

test("each labeled figure has its number before its caption and its label as its id", async ({ page }) => {
  await open(page, note);
  const figures = preview(page).locator("figure.image");
  await expect(figures).toHaveCount(2);
  expect(await figures.evaluateAll((nodes) => nodes.map((figure) => ({ id: figure.id, caption: figure.querySelector("figcaption")?.textContent, number: figure.querySelector(".figure-number")?.textContent, image: figure.querySelector("img")?.id ?? null })))).toEqual([
    { id: "fig-dot", caption: "Figure 1: The dot", number: "Figure 1", image: "" },
    { id: "fig-line", caption: "Figure 2", number: "Figure 2", image: "" },
  ]);
  // The number is heavier than the caption's own words.
  const weights = await figures.first().evaluate((figure) => {
    const number = figure.querySelector(".figure-number");
    const caption = figure.querySelector("figcaption");
    if (!number || !caption) throw new Error("no caption");
    return [getComputedStyle(number).fontWeight, getComputedStyle(caption).fontWeight];
  });
  expect(weights).toEqual(["600", "400"]);
});

test("a labeled equation shows its number at its right, as KaTeX's tag", async ({ page }) => {
  await open(page, note);
  const equation = preview(page).locator(".math-display#eq-energy");
  await expect(equation.locator(".katex-html .katex-tag")).toHaveText("(1)", { timeout: 5000 });
  const places = await equation.evaluate((element) => {
    const tag = element.querySelector(".katex-html .katex-tag");
    const base = element.querySelector(".katex-html .katex-base");
    if (!tag || !base) throw new Error("no tag");
    return { tagLeft: tag.getBoundingClientRect().left, baseRight: base.getBoundingClientRect().right };
  });
  expect(places.tagLeft).toBeGreaterThan(places.baseRight);
});

test("a reference is a link that reads the number, and one to no label stays as written", async ({ page }) => {
  await open(page, note);
  const links = preview(page).locator("a.crossref");
  await expect(links).toHaveText(["Figure 1", "Equation 1", "Figure 2"]);
  expect(await links.evaluateAll((nodes) => nodes.map((link) => link.getAttribute("href")))).toEqual(["#fig-dot", "#eq-energy", "#fig-line"]);
  await expect(preview(page).locator("p").first()).toHaveText("As Figure 1 shows and Equation 1 says, see Figure 2, and @fig:nowhere.");
  // A reference looks like any link in the note.
  const colors = await preview(page).evaluate((article) => {
    const reference = article.querySelector("a.crossref");
    const plain = document.createElement("a");
    plain.href = "#x";
    article.append(plain);
    const read = [reference ? getComputedStyle(reference).color : "", getComputedStyle(plain).color];
    plain.remove();
    return read;
  });
  expect(colors[0]).toBe(colors[1]);
});

test("a click on a reference brings its figure to the top of the preview", async ({ page }) => {
  await open(page, note);
  const figure = preview(page).locator("figure#fig-line");
  // Where the figure's top is in the window that scrolls the preview.
  const top = () => figure.evaluate((node) => Math.round(node.getBoundingClientRect().top));
  expect(await top()).toBeGreaterThan(600);
  await preview(page).locator("a.crossref", { hasText: "Figure 2" }).click();
  // The figure's top is at the preview's top, give or take its own margin.
  await expect.poll(top).toBeLessThan(40);
  expect(await top()).toBeGreaterThanOrEqual(0);
});

test("a figure added above moves every number after it, in captions and in references", async ({ page }) => {
  await open(page, note);
  await expect(preview(page).locator("figure.image figcaption")).toHaveText(["Figure 1: The dot", "Figure 2"]);
  await receive(page, { type: "openDocument", id: "Harbour.md", epoch: 2, text: note.replace("# Harbour\n", '# Harbour\n\n![First](img/z.png "New"){#fig:first}\n'), profile: "all" });
  await expect(preview(page).locator("figure.image figcaption")).toHaveText(["Figure 1: New", "Figure 2: The dot", "Figure 3"]);
  await expect(preview(page).locator("a.crossref")).toHaveText(["Figure 2", "Equation 1", "Figure 3"]);
});

test("the exported document has the same numbers", async ({ page }) => {
  await open(page, note);
  const rendered = (await receive(page, { type: "renderHTML" })) as { html: string };
  expect(rendered.html).toContain('<figure class="image" id="fig-dot"><img src="margin-file:///img/a.png" alt="A dot" data-figure="1" data-label="fig-dot"><figcaption><span class="figure-number">Figure 1</span>: The dot</figcaption></figure>');
  expect(rendered.html).toContain('<figure class="image" id="fig-line"><img src="margin-file:///img/b.png" alt="A line" data-figure="2" data-label="fig-line"><figcaption><span class="figure-number">Figure 2</span></figcaption></figure>');
  expect(rendered.html).toContain('<p>As <a class="crossref" href="#fig-dot">Figure 1</a> shows and <a class="crossref" href="#eq-energy">Equation 1</a> says, see <a class="crossref" href="#fig-line">Figure 2</a>, and @fig:nowhere.</p>');
  const equation = /<div class="math-display" id="eq-energy"[^>]*>(.*?)<\/div>/s.exec(rendered.html)?.[1] ?? "";
  // An export shows the MathML half, and the number is in it.
  expect(/<math[\s\S]*<\/math>/.exec(equation)?.[0] ?? "").toContain("<mtd><mtext>(1)</mtext></mtd>");
  expect(equation).toContain('class="katex-tag"');
});

test("a flavor that reads no labels shows the note as it was written", async ({ page }) => {
  await open(page, note, "github");
  await expect(preview(page).locator("p", { hasText: "As @fig:dot shows" })).toHaveText("As @fig:dot shows and @eq:energy says, see @fig-line, and @fig:nowhere.");
  await expect(preview(page).locator("a.crossref")).toHaveCount(0);
  await expect(preview(page).locator(".figure-number")).toHaveCount(0);
});

// M24.151: a table's labeled caption, which is Pandoc's paragraph beside the table.
const sizes = ["# Sizes", "", "See @tbl:sizes.", "", "| Thing | Size |", "| --- | --- |", "| Pier | 40 m |", "", "Table: Sizes at the *harbour* {#tbl:sizes}", "", "After the table.", ""].join("\n");

test("a labeled caption numbers its table and stands above it, and a reference reads the number", async ({ page }) => {
  await open(page, sizes);
  const figure = preview(page).locator("figure.table#tbl-sizes");
  await expect(figure.locator("figcaption")).toHaveText("Table 1: Sizes at the harbour");
  await expect(figure.locator("figcaption em")).toHaveText("harbour");
  await expect(figure.locator("table")).toHaveCount(1);
  // The caption's paragraph is the figure's now, and no paragraph of its own.
  await expect(preview(page).locator("p")).toHaveText(["See Table 1.", "After the table."]);
  expect(await preview(page).locator("a.crossref").getAttribute("href")).toBe("#tbl-sizes");
  const look = await figure.evaluate((node) => {
    const caption = node.querySelector("figcaption");
    const number = node.querySelector(".table-number");
    const table = node.querySelector("table");
    if (!caption || !number || !table) throw new Error("the figure lacks a part");
    const probe = document.createElement("span");
    probe.style.color = "var(--secondary-label)";
    caption.append(probe);
    const secondary = getComputedStyle(probe).color;
    probe.remove();
    const words = document.createRange();
    words.selectNodeContents(caption);
    const lines = new Set([...words.getClientRects()].map((rect) => Math.round(rect.top)));
    return {
      weights: [getComputedStyle(number).fontWeight, getComputedStyle(caption).fontWeight],
      color: getComputedStyle(caption).color,
      secondary,
      left: getComputedStyle(node).marginLeft,
      above: Math.round(table.getBoundingClientRect().top - caption.getBoundingClientRect().bottom),
      under: getComputedStyle(caption).paddingBottom,
      line: node.getAttribute("data-source-line"),
      lines: lines.size,
      wider: words.getBoundingClientRect().width > table.getBoundingClientRect().width,
    };
  });
  // The number is heavier than the caption's words, in the caption's secondary color.
  expect(look.weights).toEqual(["600", "400"]);
  expect(look.color).toBe(look.secondary);
  // The caption is right above the table, on one line though the table is narrower than its words.
  expect({ left: look.left, above: look.above, under: look.under, lines: look.lines, wider: look.wider }).toEqual({ left: "0px", above: 0, under: "4px", lines: 1, wider: true });
  // The figure is one block of the preview that knows its place in the note, as a table alone does.
  expect(look.line).toBe("0");
});

test("a click on a table's reference brings the table's figure to the top", async ({ page }) => {
  const long = sizes.replace("After the table.", `After the table.\n\n${filler}`).replace("See @tbl:sizes.", `See @tbl:sizes.\n\n${filler}`);
  await open(page, long);
  const figure = preview(page).locator("figure.table#tbl-sizes");
  const top = () => figure.evaluate((node) => Math.round(node.getBoundingClientRect().top));
  expect(await top()).toBeGreaterThan(600);
  await preview(page).locator("a.crossref").click();
  await expect.poll(top).toBeLessThan(40);
});

test("the exported document has the table's caption and number", async ({ page }) => {
  await open(page, sizes);
  const rendered = (await receive(page, { type: "renderHTML" })) as { html: string };
  // M24.59 moves the caption into the table, as WCAG 2.2's H39 names a table.
  expect(rendered.html).toContain('<figure class="table" id="tbl-sizes">\n\n<table><caption><span class="table-number">Table 1</span>: Sizes at the <em>harbour</em></caption>\n<thead>');
  expect(rendered.html).toContain('<p>See <a class="crossref" href="#tbl-sizes">Table 1</a>.</p>');
});
