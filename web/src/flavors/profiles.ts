import Markdown, { type MarkdownIt } from "markdown-it";
import { autolinks, strikethrough, tableAlign, tagFilter, taskLists } from "./gfm";
import { admonitions, blockquoteCallouts } from "./callouts";
import { math, mermaid } from "./math";
import { comments, criticMarkup, headingAnchors, tableOfContents, tags, wikilinks } from "./rules";

export const profileNames = ["commonmark", "github", "obsidian", "pandoc", "multimarkdown", "all"] as const;
export type ProfileName = (typeof profileNames)[number];

interface Extension {
  /** The row's name in the extension matrix in docs/SPEC.md. */
  label: string;
  syntax: string;
  source: string;
  /** The PLAN.md box that builds it, while it is not built. */
  lands?: string;
  apply?: (md: MarkdownIt, context: { profile: ProfileName; enabled: ReadonlySet<string> }) => void;
}

const define = <T extends Record<string, Extension>>(table: T): T => table;

/** Every extension in the spec's matrix, in its order. Built extensions apply in this order. */
export const extensions = define({
  core: { label: "CommonMark 0.31.2 core", syntax: "headings, lists, code, links, HTML blocks", source: "markdown-it core" },
  tables: { label: "Tables", syntax: "pipe tables", source: "markdown-it core", apply: tableAlign },
  mmdTables: { label: "Tables with colspan, rowspan, multiline, captions", syntax: "MMD tables", source: "markdown-it-multimd-table", lands: "M5.6" },
  strikethrough: {
    label: "Strikethrough",
    syntax: "`~~x~~`",
    source: "Margin rule after cmark-gfm",
    apply: (md, { enabled }) => strikethrough(md, enabled.has("singleTildeStrikethrough")),
  },
  // Built into the strikethrough rule, which every profile with this one also has.
  singleTildeStrikethrough: { label: "Single-tilde strikethrough", syntax: "`~x~`", source: "Margin rule", apply: () => {} },
  taskLists: { label: "Task lists", syntax: "`- [ ]`, `- [x]`", source: "Margin rule", apply: taskLists },
  autolinks: { label: "Extended autolinks", syntax: "bare `www.` and URLs, emails", source: "Margin rule after cmark-gfm's autolink.c", apply: autolinks },
  rawHtml: {
    label: "Raw HTML, sanitized",
    syntax: "inline and block HTML",
    source: "DOMPurify, GFM tag filter",
    // CommonMark keeps raw HTML as its spec renders it; DOMPurify in the preview still sanitizes it.
    apply: (md, { profile }) => {
      md.set({ html: true });
      if (profile !== "commonmark") tagFilter(md);
    },
  },
  footnotes: { label: "Footnotes", syntax: "`[^1]`, inline `^[x]`", source: "markdown-it-footnote", lands: "M5.6" },
  frontMatter: { label: "Front matter", syntax: "YAML `---`, TOML `+++`", source: "markdown-it-front-matter, js-yaml", lands: "M5.6" },
  math: { label: "Math", syntax: "`$x$`, `$$x$$`, `\\(x\\)`, `\\[x\\]`, ` ```math `", source: "Margin rule after @vscode/markdown-it-katex, KaTeX", apply: math },
  mermaid: { label: "Mermaid diagrams", syntax: "` ```mermaid `", source: "mermaid, loaded on first use", apply: mermaid },
  // markdown-it already writes `code.language-*`; Shiki highlights it in the post-render pass.
  codeHighlight: { label: "Code highlighting", syntax: "fenced code with a language", source: "Shiki, languages loaded on first use", apply: () => {} },
  githubAlerts: {
    label: "GitHub alerts",
    syntax: "`> [!NOTE]`",
    source: "Margin rule",
    // Obsidian callouts take GitHub's five types too, so a profile with both needs only that rule.
    apply: (md, { enabled }) => {
      if (!enabled.has("callouts")) blockquoteCallouts(md, { anyType: false });
    },
  },
  callouts: { label: "Callouts, foldable", syntax: "`> [!tip]- Title`", source: "Margin rule", apply: (md) => blockquoteCallouts(md, { anyType: true }) },
  admonitions: { label: "Admonitions", syntax: '`!!! note "Title"`, `??? note`, `:::note`', source: "Margin rule", apply: admonitions },
  wikilinks: { label: "Wikilinks and embeds", syntax: "`[[Note]]`, `[[Note|alias]]`, `[[Note#Heading]]`, `![[image.png]]`", source: "Margin rule", apply: wikilinks },
  tags: { label: "Tags", syntax: "`#tag`", source: "Margin rule", apply: tags },
  comments: { label: "Comments", syntax: "`%%hidden%%`", source: "Margin rule", apply: comments },
  highlight: { label: "Highlight", syntax: "`==x==`", source: "markdown-it-mark", lands: "M5.6" },
  superscript: { label: "Superscript", syntax: "`^x^`", source: "markdown-it-sup", lands: "M5.6" },
  subscript: { label: "Subscript", syntax: "`~x~`", source: "markdown-it-sub", lands: "M5.6" },
  definitionLists: { label: "Definition lists", syntax: "`Term` then `: Definition`", source: "markdown-it-deflist", lands: "M5.6" },
  abbreviations: { label: "Abbreviations", syntax: "`*[HTML]: Hyper Text`", source: "markdown-it-abbr", lands: "M5.6" },
  inserted: { label: "Inserted text", syntax: "`++x++`", source: "markdown-it-ins", lands: "M5.6" },
  emoji: { label: "Emoji shortcodes", syntax: "`:tada:`", source: "markdown-it-emoji", lands: "M5.6" },
  attributes: { label: "Attributes", syntax: "`{#id .class}`", source: "markdown-it-attrs, limited to id, class, width, height", lands: "M5.6" },
  headingAnchors: { label: "Heading anchors", syntax: "automatic ids", source: "Margin rule, GitHub's slugs", apply: headingAnchors },
  toc: { label: "Table of contents", syntax: "`[TOC]`, `[[_TOC_]]`, `{{TOC}}`", source: "Margin rule", apply: tableOfContents },
  breaks: { label: "Hard line breaks on single newline", syntax: "", source: "markdown-it `breaks`", apply: (md) => md.set({ breaks: true }) },
  typographer: {
    label: "Smart quotes and dashes",
    syntax: "",
    source: "markdown-it `typographer`",
    apply: (md) => {
      md.set({ typographer: true });
      md.enable(["replacements", "smartquotes"]);
    },
  },
  criticMarkup: { label: "CriticMarkup", syntax: "`{++ ++}`, `{-- --}`, `{~~ ~> ~~}`, `{== ==}`, `{>> <<}`", source: "Margin rule", apply: criticMarkup },
});

export type ExtensionName = keyof typeof extensions;

/** Which extensions each profile turns on, as the matrix in docs/SPEC.md marks them. */
export const profiles: Record<ProfileName, readonly ExtensionName[]> = {
  commonmark: ["core", "rawHtml", "codeHighlight"],
  github: [
    "core", "tables", "strikethrough", "singleTildeStrikethrough", "taskLists", "autolinks", "rawHtml", "footnotes", "frontMatter",
    "math", "mermaid", "codeHighlight", "githubAlerts", "emoji", "headingAnchors",
  ],
  obsidian: [
    "core", "tables", "strikethrough", "taskLists", "autolinks", "rawHtml", "footnotes", "frontMatter", "math", "mermaid",
    "codeHighlight", "callouts", "wikilinks", "tags", "comments", "highlight", "headingAnchors", "breaks",
  ],
  pandoc: [
    "core", "tables", "strikethrough", "taskLists", "rawHtml", "footnotes", "frontMatter", "math", "codeHighlight", "superscript",
    "subscript", "definitionLists", "attributes", "headingAnchors", "typographer",
  ],
  multimarkdown: [
    "core", "mmdTables", "strikethrough", "rawHtml", "footnotes", "frontMatter", "math", "codeHighlight", "highlight", "superscript",
    "subscript", "definitionLists", "abbreviations", "headingAnchors", "toc", "criticMarkup",
  ],
  all: [
    "core", "mmdTables", "strikethrough", "singleTildeStrikethrough", "taskLists", "autolinks", "rawHtml", "footnotes", "frontMatter",
    "math", "mermaid", "codeHighlight", "githubAlerts", "callouts", "admonitions", "wikilinks", "tags", "comments", "highlight",
    "superscript", "definitionLists", "abbreviations", "inserted", "emoji", "attributes", "headingAnchors", "toc", "criticMarkup",
  ],
};

/** The extensions still to build, each with the box that builds it. */
export function unbuilt(): string[] {
  return Object.entries(extensions).flatMap(([name, extension]: [string, Extension]) => (extension.lands ? [`${name} ${extension.lands}`] : []));
}

/** The markdown-it instance for a profile: strict CommonMark plus the profile's built extensions. */
export function createMarkdown(profile: ProfileName): MarkdownIt {
  const md = new Markdown("commonmark");
  // markdown-it writes an empty block quote as <blockquote></blockquote>; the spec has a newline inside.
  md.renderer.rules.blockquote_open = (tokens, idx, options, _env, self) => {
    const html = self.renderToken(tokens, idx, options);
    return html.endsWith("\n") ? html : `${html}\n`;
  };
  const enabled: ReadonlySet<string> = new Set(profiles[profile]);
  for (const [name, extension] of Object.entries(extensions) as [string, Extension][]) {
    if (enabled.has(name)) extension.apply?.(md, { profile, enabled });
  }
  return md;
}
