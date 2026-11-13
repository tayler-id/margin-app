import { expect, test } from "vitest";
import { extensionNames, type ProfileName, profileNames, profiles } from "../flavors/names";
import { editorParser, editorSyntax } from "./syntax";

test("every extension a profile renders has an editor counterpart", () => {
  const missing = profileNames.flatMap((profile) => profiles[profile].filter((name) => editorSyntax[name] === undefined).map((name) => `${profile} ${name}`));
  expect(missing).toEqual([]);
});

test("only extensions with no syntax, or syntax CommonMark already parses, go without a parser", () => {
  expect(extensionNames.filter((name) => editorSyntax[name] === "none")).toEqual(["headingAnchors", "breaks", "typographer"]);
  expect(extensionNames.filter((name) => editorSyntax[name] === "commonmark")).toEqual(["core", "rawHtml", "mermaid", "codeHighlight"]);
});

const watched = [
  "InlineMath", "BlockMath", "WikiLink", "Highlight", "FootnoteReference", "InlineFootnote", "FootnoteDefinition", "FrontMatter",
  "CalloutMark", "CriticInsert", "CriticDelete", "CriticSubstitute", "CriticHighlight", "CriticComment", "Strikethrough", "Subscript",
  "Superscript", "AdmonitionMark", "Tag", "Comment", "CommentBlock", "Definition", "Abbreviation", "Insert", "Attributes",
  "TableOfContents", "Emoji", "Task", "Table", "URL",
];

/** The watched nodes in the editor's syntax tree for `text`, each with the text it covers. */
function nodes(profile: ProfileName, text: string): string[] {
  const found: string[] = [];
  editorParser(profile).parse(text).iterate({
    enter: (node) => {
      if (watched.includes(node.name)) found.push(`${node.name} ${text.slice(node.from, node.to)}`);
    },
  });
  return found;
}

test("math: dollars by the renderer's rules, backslash parens and $$ blocks", () => {
  const text = "Euler $e^{i\\pi}$ and \\(x\\) but $5 and $10, or $5,$6.\n\n$$\nx^2\n$$\n";
  expect(nodes("all", text)).toEqual(["InlineMath $e^{i\\pi}$", "InlineMath \\(x\\)", "BlockMath $$\nx^2\n$$"]);
  expect(nodes("commonmark", text)).toEqual([]);
});

test("a labeled equation ends at its label where labels are read, and runs on where they are not", () => {
  const text = "$$\nx^2\n$$ {#eq:square}\n\nPlain words.\n\n$$ y $$ {#eq-y}\n";
  expect(nodes("all", text)).toEqual(["BlockMath $$\nx^2\n$$ {#eq:square}", "BlockMath $$ y $$ {#eq-y}"]);
  expect(nodes("pandoc", text)).toEqual(["BlockMath $$\nx^2\n$$ {#eq:square}", "BlockMath $$ y $$ {#eq-y}"]);
  // GitHub reads no labels, so its first block never closes, in the editor as in its preview.
  expect(nodes("github", text)).toEqual(["BlockMath $$\nx^2\n$$ {#eq:square}\n\nPlain words.\n\n$$ y $$ {#eq-y}\n"]);
});

test("wikilinks and embeds in Obsidian, not in GitHub", () => {
  const text = "See [[Plans#Q3|the plan]] and ![[photo.png]].\n";
  expect(nodes("obsidian", text)).toEqual(["WikiLink [[Plans#Q3|the plan]]", "WikiLink ![[photo.png]]"]);
  expect(nodes("github", text)).toEqual([]);
});

test("highlight, inserted text, superscript and emoji", () => {
  expect(nodes("obsidian", "Mark ==this== now.\n")).toEqual(["Highlight ==this=="]);
  expect(nodes("all", "Add ++this++ now.\n")).toEqual(["Insert ++this++"]);
  expect(nodes("pandoc", "E = mc^2^.\n")).toEqual(["Superscript ^2^"]);
  expect(nodes("github", "Done :tada:\n")).toEqual(["Emoji :tada:"]);
});

test("footnote references, inline footnotes and definitions", () => {
  expect(nodes("github", "Claim[^1] and ^[inline].\n\n[^1]: Source.\n")).toEqual([
    "FootnoteReference [^1]",
    "InlineFootnote ^[inline]",
    "FootnoteDefinition [^1]: Source.",
  ]);
});

test("front matter only at the top of the note", () => {
  expect(nodes("github", "---\nflavor: github\n---\nBody\n")).toEqual(["FrontMatter ---\nflavor: github\n---"]);
  expect(nodes("github", "Body\n\n+++\nflavor = 1\n+++\n")).toEqual([]);
});

test("callouts: any type in Obsidian, GitHub's five without a title in GitHub", () => {
  expect(nodes("obsidian", "> [!tip]- Title\n> Body\n")).toEqual(["CalloutMark [!tip]-"]);
  expect(nodes("github", "> [!NOTE]\n> Body\n\n> [!tip] Title\n> Body\n")).toEqual(["CalloutMark [!NOTE]"]);
  expect(nodes("commonmark", "> [!NOTE]\n> Body\n")).toEqual([]);
});

test("CriticMarkup in MultiMarkdown", () => {
  expect(nodes("multimarkdown", "Add {++new++}, cut {--old--}, swap {~~a~>b~~}, mark {==key==}, note {>>why<<}.\n")).toEqual([
    "CriticInsert {++new++}",
    "CriticDelete {--old--}",
    "CriticSubstitute {~~a~>b~~}",
    "CriticHighlight {==key==}",
    "CriticComment {>>why<<}",
  ]);
});

test("~x~ is strikethrough in GitHub and subscript in Pandoc", () => {
  expect(nodes("github", "~soft~ and ~~hard~~\n")).toEqual(["Strikethrough ~soft~", "Strikethrough ~~hard~~"]);
  expect(nodes("pandoc", "~soft~ and ~~hard~~\n")).toEqual(["Subscript ~soft~", "Strikethrough ~~hard~~"]);
});

test("admonition and container lines", () => {
  expect(nodes("all", '!!! note "Title"\n    Body.\n\n::: tip\nText\n:::\n')).toEqual(["AdmonitionMark !!! note \"Title\"", "AdmonitionMark ::: tip", "AdmonitionMark :::"]);
});

test("tags after whitespace, and %%comments%% inline and as blocks", () => {
  expect(nodes("obsidian", "Filed #work but a#b and #5.\n")).toEqual(["Tag #work"]);
  expect(nodes("obsidian", "Seen %%hidden%% text.\n\n%%\nblock\n%%\n")).toEqual(["Comment %%hidden%%", "CommentBlock %%\nblock\n%%"]);
});

test("definition lists, abbreviations, attributes and table of contents markers", () => {
  expect(nodes("pandoc", "Term\n: Definition.\n")).toEqual(["Definition : Definition."]);
  expect(nodes("multimarkdown", "*[HTML]: Hyper Text Markup Language\n")).toEqual(["Abbreviation *[HTML]: Hyper Text Markup Language"]);
  expect(nodes("pandoc", "# Title {#custom .wide}\n")).toEqual(["Attributes {#custom .wide}"]);
  expect(nodes("multimarkdown", "[TOC]\n\n{{TOC}}\n")).toEqual(["TableOfContents [TOC]", "TableOfContents {{TOC}}"]);
});

test("GFM tables, tasks and autolinks in GitHub", () => {
  expect(nodes("github", "| a |\n| - |\n| 1 |\n\n- [ ] open\n\nwww.example.com\n")).toEqual(["Table | a |\n| - |\n| 1 |", "Task [ ] open", "URL www.example.com"]);
});
