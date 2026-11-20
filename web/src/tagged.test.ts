// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { type BlockStyle, taggedBlocks } from "./tagged";

// M24.592: the export document's blocks, as native lays them out and tags them.

/** A style that names the element it came from, so a test sees which element each block read. */
const style = (element: Element): BlockStyle => ({ font: element.tagName.toLowerCase(), size: 15, weight: 400, italic: false, color: "#000000", lineHeight: 23, before: 0, after: 15, align: "left" });
const s = (tag: string): BlockStyle => ({ font: tag, size: 15, weight: 400, italic: false, color: "#000000", lineHeight: 23, before: 0, after: 15, align: "left" });

function blocks(html: string) {
  const article = document.createElement("article");
  article.innerHTML = html;
  return taggedBlocks(article, style);
}

test("headings and paragraphs are runs that keep emphasis, code, strike-through, links and a passage's language", () => {
  expect(blocks('<h1>Harbour <em>notes</em></h1><p>The <strong>pier</strong> runs <code>40 m</code>, <del>fifty</del> <a href="https://example.com/tides">tides</a> and <span lang="fr">le quai</span>.</p>')).toEqual([
    { role: "H1", runs: [{ text: "Harbour " }, { text: "notes", italic: true }], style: s("h1") },
    {
      role: "P",
      runs: [{ text: "The " }, { text: "pier", bold: true }, { text: " runs " }, { text: "40 m", code: true }, { text: ", " }, { text: "fifty", strike: true }, { text: " " }, { text: "tides", link: "https://example.com/tides" }, { text: " and " }, { text: "le quai", lang: "fr" }, { text: "." }],
      style: s("p"),
    },
  ]);
});

test("lists keep their labels, a task its box, and an item's own blocks", () => {
  expect(blocks('<ol start="3"><li>Moor the boat</li><li><p>Tie the line</p><ul><li>Twice</li></ul></li></ol><ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" checked disabled> Lamps</li><li class="task-list-item"><input type="checkbox" disabled> Posts</li></ul>')).toEqual([
    {
      role: "L",
      ordered: true,
      items: [
        { label: "3.", blocks: [{ role: "P", runs: [{ text: "Moor the boat" }], style: s("li") }] },
        { label: "4.", blocks: [{ role: "P", runs: [{ text: "Tie the line" }], style: s("p") }, { role: "L", ordered: false, items: [{ label: "•", blocks: [{ role: "P", runs: [{ text: "Twice" }], style: s("li") }] }], style: s("ul") }] },
      ],
      style: s("ol"),
    },
    {
      role: "L",
      ordered: false,
      items: [
        { label: "☑", blocks: [{ role: "P", runs: [{ text: "Lamps" }], style: s("li") }] },
        { label: "☐", blocks: [{ role: "P", runs: [{ text: "Posts" }], style: s("li") }] },
      ],
      style: s("ul"),
    },
  ]);
});

test("a table keeps its caption and which cells are headers, a figure its alt text and caption, and code its language", () => {
  expect(blocks('<table><caption>Posts</caption><thead><tr><th>Post</th><th>Height</th></tr></thead><tbody><tr><td>North</td><td><strong>3</strong> m</td></tr></tbody></table><figure class="image"><img src="margin-file://Trip/map.png" alt="A map of the pier"><figcaption>The north pier</figcaption></figure><p><img src="margin-file://Trip/lamp.png" alt="A lamp"></p><pre><code class="language-swift">let pier = 40\n</code></pre>')).toEqual([
    { role: "Table", caption: [{ text: "Posts" }], rows: [[{ header: true, runs: [{ text: "Post" }] }, { header: true, runs: [{ text: "Height" }] }], [{ header: false, runs: [{ text: "North" }] }, { header: false, runs: [{ text: "3", bold: true }, { text: " m" }] }]], style: s("table") },
    { role: "Figure", src: "margin-file://Trip/map.png", alt: "A map of the pier", caption: [{ text: "The north pier" }], style: s("figure") },
    { role: "Figure", src: "margin-file://Trip/lamp.png", alt: "A lamp", style: s("p") },
    { role: "Code", text: "let pier = 40", language: "swift", style: s("pre") },
  ]);
});

test("a quote holds its blocks, a rule stands alone, display math gives its source as alt text, and a container's blocks are read through it", () => {
  expect(blocks('<blockquote><p>Mind the step.</p></blockquote><hr><div class="math-block"><math><semantics><mi>x</mi><annotation encoding="application/x-tex">x^2</annotation></semantics></math></div><div class="callout"><p>Low water at six.</p></div>')).toEqual([
    { role: "BlockQuote", blocks: [{ role: "P", runs: [{ text: "Mind the step." }], style: s("p") }], style: s("blockquote") },
    { role: "Rule" },
    { role: "Formula", alt: "x^2", style: s("div") },
    { role: "P", runs: [{ text: "Low water at six." }], style: s("p") },
  ]);
});
