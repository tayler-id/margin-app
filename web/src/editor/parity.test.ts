import { expect, test } from "vitest";
import type { ProfileName } from "../flavors/names";
import { createMarkdown } from "../flavors/profiles";
import { editorParser } from "./syntax";

/** The text each node named `name` covers in the editor's tree for `text`. */
function editorNodes(profile: ProfileName, text: string, name: string): string[] {
  const found: string[] = [];
  editorParser(profile).parse(text).iterate({
    enter: (node) => {
      if (node.name === name) found.push(text.slice(node.from, node.to));
    },
  });
  return found;
}

/** Whether the editor marks `name`, over exactly `span` when one is given. */
function editorHas(profile: ProfileName, text: string, name: string, span?: string): boolean {
  const nodes = editorNodes(profile, text, name);
  return span === undefined ? nodes.length > 0 : nodes.includes(span);
}

// One input, two verdicts: does the renderer write the construct, and does the editor mark it?
// The two must agree, or highlighting tells the user something the preview does not show.
const cases: { profile: ProfileName; text: string; node: string; span?: string; rendered: (html: string) => boolean; is: boolean }[] = [
  { profile: "all", text: "a $$x$$ b\n", node: "InlineMath", span: "$$x$$", rendered: (h) => h.includes('class="math-display"'), is: true },
  { profile: "all", text: "$$\nx\n", node: "BlockMath", rendered: (h) => h.includes('class="math-display"'), is: true },
  { profile: "all", text: "$$y$$ starts a line\n", node: "InlineMath", span: "$$y$$", rendered: (h) => h.includes('<p><span class="math-display">y</span>'), is: true },
  // M24.15: a label after the closing dollars ends the equation where labels are read, and nowhere else.
  { profile: "all", text: "$$\nx\n$$ {#eq:x}\n\nwords\n", node: "BlockMath", span: "$$\nx\n$$ {#eq:x}", rendered: (h) => h.includes('<div class="math-display" id="eq-x" data-number="1">x</div>\n<p>words</p>'), is: true },
  { profile: "all", text: "$$ x $$ {#eq-x}\nwords\n", node: "BlockMath", span: "$$ x $$ {#eq-x}", rendered: (h) => h.includes('<div class="math-display" id="eq-x" data-number="1">x</div>\n<p>words</p>'), is: true },
  { profile: "github", text: "$$\nx\n$$ {#eq:x}\n\nwords\n", node: "BlockMath", span: "$$\nx\n$$ {#eq:x}", rendered: (h) => h.includes("<p>words</p>"), is: false },
  { profile: "all", text: "$$ {#eq:x}\nx\n$$\n\nwords\n", node: "BlockMath", span: "$$ {#eq:x}\nx\n$$", rendered: (h) => h.includes('<div class="math-display">{#eq:x}\nx</div>\n<p>words</p>'), is: true },
  { profile: "obsidian", text: "seen\n\n%%\nhidden\n", node: "CommentBlock", rendered: (h) => !h.includes("hidden"), is: true },
  { profile: "all", text: "---\ntitle: x\n", node: "FrontMatter", rendered: (h) => !h.includes("title: x"), is: false },
  { profile: "all", text: "{~~a~~}\n", node: "CriticSubstitute", rendered: (h) => h.includes("<ins>"), is: false },
  { profile: "obsidian", text: "[[ ]]\n", node: "WikiLink", rendered: (h) => h.includes('class="wikilink"'), is: false },
  { profile: "all", text: ":::note,junk\n", node: "AdmonitionMark", rendered: (h) => h.includes('class="callout"'), is: false },
  { profile: "github", text: "Done :nosuchcode: now\n", node: "Emoji", rendered: (h) => !h.includes(":nosuchcode:"), is: false },
  { profile: "github", text: "Done :tada: now\n", node: "Emoji", rendered: (h) => h.includes("\u{1F389}"), is: true },
  { profile: "github", text: "Fine :) thanks\n", node: "Emoji", rendered: (h) => !h.includes(":)"), is: false },
];

for (const { profile, text, node, span, rendered, is } of cases) {
  test(`${JSON.stringify(text)} in ${profile}: the renderer and the editor agree`, () => {
    const html = createMarkdown(profile).render(text);
    expect({ renderer: rendered(html), editor: editorHas(profile, text, node, span) }).toEqual({ renderer: is, editor: is });
  });
}

test("an unclosed --- at the top is a thematic break in the editor too, and the lines after it still parse", () => {
  expect(createMarkdown("all").render("---\ntitle: x\n")).toBe("<hr />\n<p>title: x</p>\n");
  expect(editorNodes("all", "---\ntitle: x\n", "HorizontalRule")).toEqual(["---"]);
  expect(editorNodes("all", "---\ntitle: x\n", "Paragraph")).toEqual(["title: x"]);
});
