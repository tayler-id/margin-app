// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import gfm from "../../spec/cmark-gfm-extensions-0.29.0.gfm.13.txt?raw";
import commonmark from "../../spec/commonmark-0.31.2.txt?raw";
import { profileNames } from "../flavors/names";
import { createMarkdown } from "../flavors/profiles";
import { parseSpecExamples } from "../flavors/spec-examples";
import { mixedNote } from "../../e2e/corpus";
import { type Block, BlockRenderer, blockLine, isBlockMark, previewBlocks, reconcile, renderBlocks } from "./blocks";

const fixtures = Object.values(import.meta.glob<string>("../../fixtures/flavors/**/*.md", { query: "?raw", import: "default", eager: true }));
const sources = [...parseSpecExamples(commonmark).map((e) => e.markdown), ...parseSpecExamples(gfm).map((e) => e.markdown), ...fixtures];

describe("blocks", () => {
  test("the blocks join to exactly what the renderer writes, for every spec example and fixture under every profile", () => {
    const mismatches: string[] = [];
    for (const profile of profileNames) {
      const md = createMarkdown(profile);
      for (const source of sources) if (renderBlocks(md, source).join("") !== md.render(source)) mismatches.push(`${profile}: ${JSON.stringify(source.slice(0, 60))}`);
    }
    expect(sources.length).toBeGreaterThan(700);
    expect(mismatches).toEqual([]);
  });

  test("top-level blocks split apart, and raw HTML that stays open holds the blocks after it", () => {
    const md = createMarkdown("github");
    expect(renderBlocks(md, "# Title\n\nA <kbd>K</kbd> key.\n\n- one\n- two\n")).toEqual(["<h1 id=\"title\">Title</h1>\n", "<p>A <kbd>K</kbd> key.</p>\n", "<ul>\n<li>one</li>\n<li>two</li>\n</ul>\n"]);
    expect(renderBlocks(md, "<details>\n<summary>More</summary>\n\nInside **here**.\n\n</details>\n\nAfter.\n")).toEqual([
      "<details>\n<summary>More</summary>\n<p>Inside <strong>here</strong>.</p>\n</details>\n",
      "<p>After.</p>\n",
    ]);
    expect(renderBlocks(md, "Open <b>bold\n\nstill bold\n\n# and a heading\n")).toHaveLength(1);
    expect(renderBlocks(md, "<div>\n\nnever closed\n\nlast\n")).toHaveLength(1);
    expect(renderBlocks(md, "Zero.\n\nFirst.\n\n<!-- a comment -->\n\nLast.\n")).toEqual(["<p>Zero.</p>\n", "<p>First.</p>\n<!-- a comment -->\n<p>Last.</p>\n"]);
  });
});

describe("reconcile", () => {
  function build(html: string): Node[] {
    const holder = document.createElement("div");
    holder.innerHTML = html;
    return [...holder.childNodes];
  }
  const shows = (root: Element) => [...root.children].map((element) => element.outerHTML);
  const blocks = (...html: string[]): Block[] => html.map((part, index) => ({ html: part, line: index * 2 }));

  test("blocks whose HTML did not change keep their nodes, and a changed paragraph is morphed in place", () => {
    const root = document.createElement("article");
    reconcile(root, blocks("<h1>A</h1>\n", "<p>one</p>\n", "<p>two</p>\n"), build);
    const [heading, first, second] = [...root.children];
    reconcile(root, blocks("<h1>A</h1>\n", "<p>one more</p>\n", "<p>two</p>\n"), build);
    expect(shows(root)).toEqual(["<h1>A</h1>", "<p>one more</p>", "<p>two</p>"]);
    expect([...root.children]).toEqual([heading, first, second]);
    expect([...root.children].map((element, index) => element === [heading, first, second][index])).toEqual([true, true, true]);
  });

  test("an inserted block lands in its place, a removed one goes, and a moved one moves", () => {
    const root = document.createElement("article");
    reconcile(root, blocks("<p>a</p>\n", "<p>b</p>\n", "<p>c</p>\n"), build);
    const [a, b, c] = [...root.children];
    reconcile(root, blocks("<p>a</p>\n", "<h2>new</h2>\n", "<p>b</p>\n", "<p>c</p>\n"), build);
    expect(shows(root)).toEqual(["<p>a</p>", "<h2>new</h2>", "<p>b</p>", "<p>c</p>"]);
    reconcile(root, blocks("<p>c</p>\n", "<p>a</p>\n"), build);
    expect(shows(root)).toEqual(["<p>c</p>", "<p>a</p>"]);
    expect([root.children[0] === c, root.children[1] === a, b?.isConnected]).toEqual([true, true, false]);
  });

  test("what a post-render pass put in a block stays when the block is unchanged", () => {
    const root = document.createElement("article");
    reconcile(root, blocks("<p>x</p>\n", "<pre class=\"mermaid\">graph</pre>\n"), build);
    const diagram = document.createElement("div");
    diagram.className = "mermaid-diagram";
    root.querySelector("pre.mermaid")?.replaceWith(diagram);
    reconcile(root, blocks("<p>x and y</p>\n", "<pre class=\"mermaid\">graph</pre>\n"), build);
    expect(shows(root)).toEqual(["<p>x and y</p>", "<div class=\"mermaid-diagram\"></div>"]);
    expect(root.children[1]).toBe(diagram);
  });

  test("a block whose tag changed is built fresh, and nodes from before the first block are dropped", () => {
    const root = document.createElement("article");
    root.innerHTML = "<p>stale</p>";
    reconcile(root, blocks("<p>one</p>\n"), build);
    const paragraph = root.children[0];
    reconcile(root, blocks("<h1>one</h1>\n"), build);
    expect(shows(root)).toEqual(["<h1>one</h1>"]);
    expect(paragraph?.isConnected).toBe(false);
  });
});

describe("BlockRenderer", () => {
  function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const snippets = ["a", " ", "\n", "\n\n", "# ", "## Same\n", "- ", "1. ", "> ", "> [!NOTE]\n> ", "```", "```js\n", "~~~", "$$", "$", "|", "| a | b |\n|---|---|\n", "---", "***", "===", "    ", "<div>", "</div>", "<details>\n\n", "<!-- c -->", "[x]: /u\n", "[x]", "[^1]", "[^1]: n\n", "^[f]", "*[A]: b\n", "A", "[TOC]\n", "{.c}", "*", "_", "`", "\\", "~~", "==", "++", "[[w]]", "#tag", ":tada:", "{++a++}", "::: note\n", "!!! note\n", "%%", "Term\n: def\n", "+++\n", "[cap]\n"];
  const bases = [mixedNote(160), [fixtures.join("\n\n"), mixedNote(40)].join("\n\n")];

  // 3,600 renders take about 3 s on a quiet Mac. Other work on the machine pushed them past Vitest's
  // default 5 s, so the test has room. It checks what each render makes, not how fast.
  test("an edit anywhere renders exactly as a full parse does, over 3,600 random edits of which a thousand take the window path", () => {
    const failures: string[] = [];
    let windows = 0;
    let steps = 0;
    for (const [index, profile] of profileNames.entries()) {
      const md = createMarkdown(profile);
      for (const [baseIndex, base] of bases.entries()) {
        const random = seeded(index * 10 + baseIndex + 1);
        const renderer = new BlockRenderer(md);
        let src = base;
        renderer.render(src);
        for (let step = 0; step < 300 && failures.length === 0; step += 1) {
          let at = Math.floor(random() * (src.length + 1));
          if (random() < 0.4) at = src.lastIndexOf("\n", at - 1) + 1;
          if (random() < 0.3 && src.length > 0) src = src.slice(0, at) + src.slice(at + 1 + Math.floor(random() * 12));
          else src = src.slice(0, at) + (snippets[Math.floor(random() * snippets.length)] ?? "") + src.slice(at);
          const got = renderer.render(src);
          steps += 1;
          if (renderer.path === "window") windows += 1;
          if (JSON.stringify(got) !== JSON.stringify(previewBlocks(md, src))) failures.push(`${profile}, base ${baseIndex}, step ${step}, ${renderer.path}: ${JSON.stringify(src.slice(Math.max(0, at - 40), at + 40))}`);
        }
      }
    }
    expect(failures).toEqual([]);
    expect(steps).toBe(3600);
    expect(windows).toBeGreaterThan(1000);
  }, 30_000);

  test("typing into a paragraph re-parses a window, also below an edit that added a line, and an edit to a heading parses it all", () => {
    const md = createMarkdown("all");
    const renderer = new BlockRenderer(md);
    let src = "# Top\n\nFirst paragraph.\n\nSecond paragraph.\n\n## Next\n\nThird.\n";
    renderer.render(src);
    src = src.replace("Second paragraph.", "Second paragraph, longer.");
    expect([renderer.render(src), renderer.path]).toEqual([previewBlocks(md, src), "window"]);
    src = src.replace("First paragraph.", "First paragraph\nnow on two lines.");
    expect([renderer.render(src), renderer.path]).toEqual([previewBlocks(md, src), "window"]);
    src = src.replace("Third.", "Third, below the new line.");
    expect([renderer.render(src), renderer.path]).toEqual([previewBlocks(md, src), "window"]);
    src = src.replace("## Next", "## Renamed");
    expect([renderer.render(src), renderer.path]).toEqual([previewBlocks(md, src), "full"]);
    expect([renderer.render(src), renderer.path]).toEqual([previewBlocks(md, src), "unchanged"]);
    src = "[ref]: /u\n\n" + src;
    renderer.render(src);
    src = src.replace("Third.", "Third [ref].");
    expect([renderer.render(src), renderer.path]).toEqual([previewBlocks(md, src), "full"]);
  });
});

describe("source lines", () => {
  test("each block element counts its line from its block, and each block knows the line it starts on", () => {
    const md = createMarkdown("commonmark");
    expect(previewBlocks(md, "# Title\n\nPara one\ncontinues.\n\n- a\n- b\n")).toEqual([
      { html: '<h1 data-source-line="0">Title</h1>\n', line: 0 },
      { html: '<p data-source-line="0">Para one\ncontinues.</p>\n', line: 2 },
      { html: '<ul data-source-line="0">\n<li data-source-line="0">a</li>\n<li data-source-line="1">b</li>\n</ul>\n', line: 5 },
    ]);
    expect(previewBlocks(md, "Lead.\n\n<details>\n\nInside.\n\n</details>\n")).toEqual([
      { html: '<p data-source-line="0">Lead.</p>\n', line: 0 },
      { html: '<details>\n<p data-source-line="2">Inside.</p>\n</details>\n', line: 2 },
    ]);
  });

  test("a kept block takes its new line when lines above it come or go", () => {
    const root = document.createElement("article");
    const build = (html: string) => {
      const holder = document.createElement("div");
      holder.innerHTML = html;
      return [...holder.childNodes];
    };
    reconcile(root, [{ html: "<p>a</p>\n", line: 0 }, { html: "<p>b</p>\n", line: 2 }], build);
    const [a, b] = [...root.children];
    reconcile(root, [{ html: "<h1>new</h1>\n", line: 0 }, { html: "<p>a</p>\n", line: 2 }, { html: "<p>b</p>\n", line: 4 }], build);
    const marks = [...root.childNodes].filter(isBlockMark);
    expect(marks.map(blockLine)).toEqual([0, 2, 4]);
    expect([root.children[1] === a, root.children[2] === b]).toEqual([true, true]);
  });
});
