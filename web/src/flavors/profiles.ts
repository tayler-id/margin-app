/// <reference path="./plugins.d.ts" />
import Markdown, { type MarkdownIt, type StateCore } from "markdown-it";
import abbr from "markdown-it-abbr";
import attrs from "markdown-it-attrs";
import deflist from "markdown-it-deflist";
import { full as emojiFull } from "markdown-it-emoji";
import footnote from "markdown-it-footnote";
import ins from "markdown-it-ins";
import mark from "markdown-it-mark";
import multimdTable from "markdown-it-multimd-table";
import sub from "markdown-it-sub";
import sup from "markdown-it-sup";
import { frontMatter } from "./front-matter";
import { alignCells, autolinks, strikethrough, tableAlign, tagFilter, taskLists } from "./gfm";
import { type ExtensionName, profileNames, type ProfileName, profiles } from "./names";
import { admonitions, blockquoteCallouts } from "./callouts";
import { conditional } from "./conditional";
import { crossReferences } from "./crossrefs";
import { erDiagramOf } from "../schema/er";
import { fence, math, mermaid, schemaDiagrams } from "./math";
import { htmlBlocks } from "../preview/html-blocks";
import { comments, criticMarkup, headingAnchors, tableOfContents, tags, wikilinks } from "./rules";

export { type ExtensionName, profileNames, type ProfileName, profiles };

interface Context {
  profile: ProfileName;
  enabled: ReadonlySet<string>;
  /** False runs multimd-table and markdown-it-attrs without Margin's shortcuts, for tests that compare the two. */
  prechecks: boolean;
}

interface Extension {
  /** The row's name in the extension matrix in docs/SPEC.md. */
  label: string;
  syntax: string;
  source: string;
  /** The PLAN.md box that builds it, while it is not built. */
  lands?: string;
  apply?: (md: MarkdownIt, context: Context) => void;
}

type BlockRule = Parameters<MarkdownIt["block"]["ruler"]["at"]>[1];

/**
 * multimd-table builds a new state machine on every try, and markdown-it tries it on nearly every
 * line, as a paragraph can end at a table. A table's first line holds a `|`, as a row or a
 * separator does, or starts with `[`, as a caption does, so any other line returns false first.
 * That took 5 ms off the All profile's parse of a 2,000-line note.
 */
function fromATableLine(rule: BlockRule): BlockRule {
  return (state, startLine, endLine, silent) => {
    const from = state.bMarks[startLine];
    const to = state.eMarks[startLine];
    const indent = state.sCount[startLine];
    if (from === undefined || to === undefined || indent === undefined) return rule(state, startLine, endLine, silent);
    if (from + indent < to && state.src.charCodeAt(from + indent) === 0x5b) return rule(state, startLine, endLine, silent);
    for (let at = from; at < to; at += 1) if (state.src.charCodeAt(at) === 0x7c) return rule(state, startLine, endLine, silent);
    return false;
  };
}

type CoreRule = Parameters<MarkdownIt["core"]["ruler"]["before"]>[2];

/**
 * markdown-it-attrs tries a dozen patterns at every token. Each one needs a `{` in a token's
 * info, in a text token, or opening a paragraph alone or after a rule, except the two that
 * spread table spans, and those change nothing while hide_spans holds the spans out of sight. So
 * a note with none of those skips the rule, which took 4 ms off the All profile's parse of a
 * 2,000-line note full of math.
 */
function whenAttributesCouldApply(rule: CoreRule): CoreRule {
  return (state) => {
    const could = state.tokens.some(
      (token) =>
        token.info.includes("{") ||
        (token.type === "inline" && /^(?: {0,3}[-*_]{3,} ?)?\{/.test(token.content)) ||
        (token.children ?? []).some((child) => child.type === "text" && child.content.includes("{")),
    );
    return could ? rule(state) : false;
  };
}

/** Every extension in the spec's matrix, in its order. Built extensions apply in this order. */
export const extensions: Record<ExtensionName, Extension> = {
  core: { label: "CommonMark 0.31.2 core", syntax: "headings, lists, code, links, HTML blocks", source: "markdown-it core" },
  tables: { label: "Tables", syntax: "pipe tables", source: "markdown-it core", apply: tableAlign },
  mmdTables: { label: "Tables with colspan, rowspan, multiline, captions", syntax: "MMD tables", source: "markdown-it-multimd-table",
    apply: (md, { prechecks }) => {
      md.enable("table");
      // multimd-table 4.2.3 merges its options with md.utils.assign, which markdown-it 15 dropped.
      // It touches md only there and for md.block.ruler; its rules reach markdown-it through state.md.
      const block = { ruler: { at: (name: string, rule: BlockRule, options?: Parameters<typeof md.block.ruler.at>[2]) => md.block.ruler.at(name, prechecks ? fromATableLine(rule) : rule, options) } };
      const host = { utils: { ...md.utils, assign: Object.assign }, block } as unknown as MarkdownIt;
      multimdTable(host, { multiline: true, rowspan: true, headerless: true, multibody: true, autolabel: true });
      alignCells(md);
    },
  },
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
  footnotes: { label: "Footnotes", syntax: "`[^1]`, inline `^[x]`", source: "markdown-it-footnote", apply: (md) => md.use(footnote) },
  frontMatter: { label: "Front matter", syntax: "YAML `---`, TOML `+++`", source: "Margin rule, js-yaml", apply: frontMatter },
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
  highlight: { label: "Highlight", syntax: "`==x==`", source: "markdown-it-mark", apply: (md) => md.use(mark) },
  superscript: { label: "Superscript", syntax: "`^x^`", source: "markdown-it-sup", apply: (md) => md.use(sup) },
  subscript: { label: "Subscript", syntax: "`~x~`", source: "markdown-it-sub", apply: (md) => md.use(sub) },
  definitionLists: { label: "Definition lists", syntax: "`Term` then `: Definition`", source: "markdown-it-deflist", apply: (md) => md.use(deflist) },
  abbreviations: { label: "Abbreviations", syntax: "`*[HTML]: Hyper Text`", source: "markdown-it-abbr", apply: (md) => md.use(abbr) },
  inserted: { label: "Inserted text", syntax: "`++x++`", source: "markdown-it-ins", apply: (md) => md.use(ins) },
  // Shortcodes only: GitHub leaves text emoticons such as :) as they are.
  emoji: { label: "Emoji shortcodes", syntax: "`:tada:`", source: "markdown-it-emoji", apply: (md) => md.use(emojiFull, { shortcuts: {} }) },
  attributes: {
    label: "Attributes",
    syntax: "`{#id .class}`",
    source: "markdown-it-attrs, limited to id, class, width, height",
    apply: (md, { prechecks }) => {
      const core = { ruler: { before: (before: string, name: string, rule: CoreRule, options?: Parameters<typeof md.core.ruler.before>[3]) => md.core.ruler.before(before, name, prechecks ? whenAttributesCouldApply(rule) : rule, options) } };
      attrs(new Proxy(md, { get: (target, key, receiver) => (key === "core" ? core : Reflect.get(target, key, receiver)) }), { allowedAttributes: ["id", "class", "width", "height"] });
      // markdown-it-attrs spreads a cell's colspan or rowspan by hiding the cells it covers.
      // MultiMarkdown tables already write one cell per span, so it would hide the spanning cell
      // itself. Spans cannot come from attributes here, so its rule runs with them out of sight.
      const swap = (from: string, to: string) => (state: StateCore) => {
        for (const token of state.tokens) {
          if (token.type !== "td_open" && token.type !== "th_open") continue;
          token.attrs = token.attrs?.map(([name, value]) => [name === `${from}colspan` ? `${to}colspan` : name === `${from}rowspan` ? `${to}rowspan` : name, value]) ?? null;
        }
      };
      md.core.ruler.before("curly_attributes", "hide_spans", swap("", "margin-span-"));
      md.core.ruler.after("curly_attributes", "show_spans", swap("margin-span-", ""));
      // A note may size an image and add its own classes, but not borrow Margin's to look like its
      // UI. Margin's own rules set some classes through attributes too, so only what the {...}
      // syntax added is checked.
      const everyToken = (state: StateCore) => state.tokens.flatMap((token) => [token, ...(token.children ?? [])]);
      const ownClasses = new WeakMap<object, string[]>();
      md.core.ruler.before("curly_attributes", "own_classes", (state) => {
        for (const token of everyToken(state)) {
          const value = token.attrGet("class");
          if (value !== null) ownClasses.set(token, String(value).split(/\s+/));
        }
      });
      md.core.ruler.after("show_spans", "limit_attributes", (state) => {
        for (const token of everyToken(state)) {
          if (!token.attrs) continue;
          const own = ownClasses.get(token) ?? [];
          token.attrs = token.attrs.flatMap(([name, raw]): [string, string][] => {
            const value = String(raw);
            if ((name === "width" || name === "height") && !/^\d+$/.test(value)) return [];
            if (name !== "class") return [[name, value]];
            const kept = value.split(/\s+/).filter((c) => c !== "" && (own.includes(c) || !marginClasses.has(c)));
            return kept.length > 0 ? [[name, kept.join(" ")]] : [];
          });
        }
      });
    },
  },
  crossReferences: { label: "Cross-references", syntax: "`{#fig:id}`, `{#eq:id}`, `{#tbl:id}`, `@fig:id`", source: "Margin rule, with pandoc-crossref's and Quarto's labels", apply: crossReferences },
  conditional: { label: "Conditional content", syntax: '`::: {.content-visible when-format="pdf"}`, `.content-hidden`, `unless-format`', source: "Quarto", apply: conditional },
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
};

/** Class names Margin's own markup uses, which a note's `{.class}` attributes may not add. */
const marginClasses = new Set([
  "callout", "callout-title", "wikilink", "embed", "tag", "toc", "critic-comment", "math-inline", "math-display", "mermaid",
  "mermaid-diagram", "schema-diagram", "schema-diagram-note", "shiki", "katex", "katex-display", "footnote-ref", "footnotes", "footnotes-list", "footnote-item",
  "footnote-backref", "footnotes-sep", "cm-search-term",
]);

/** The spec's conflict rules, word for word; a test holds them to docs/SPEC.md. docs/flavors.md lists them. */
export const conflicts = [
  "`~x~` is strikethrough in GitHub and subscript in Pandoc and MultiMarkdown. **All** follows GitHub, because GitHub-style notes are the common case. Choose the Pandoc or MultiMarkdown profile for subscript.",
  "`$` is math only when it follows the KaTeX plugin's rules, so `$5 and $10` stays text. A fixture proves it. `$$x$$` inside a paragraph is displayed math.",
  "An unclosed `$$` block or `%%` comment runs to the end of its container, as an unclosed code fence does, in the editor and the preview alike. An unclosed `---` at the top of a note is a thematic break, not front matter.",
  "`> [!type]` is a GitHub alert in GitHub and an Obsidian callout in Obsidian and All. Callouts take GitHub's five types too, and alerts, callouts, admonitions and `:::` containers all render the same markup, so a GitHub note reads the same in All.",
  "A single newline is a hard break only in the Obsidian profile.",
  "Smart typography is on only in Pandoc, because it rewrites quotes and dashes the user typed.",
] as const;

/** Constructs Margin does not render, what it shows instead, and why. docs/flavors.md lists them. */
export const unsupported = [
  { construct: "Pandoc citations and cross-references", shown: "Plain text", reason: "They need a bibliography and a numbering pass over the whole document." },
  { construct: "MDX JSX", shown: "The Markdown renders and the JSX shows as code", reason: "Margin runs no components." },
  { construct: "R Markdown and Quarto code execution", shown: "Code blocks", reason: "Margin never runs code from a note." },
  { construct: "PlantUML and Graphviz", shown: "Code blocks", reason: "They need external tools." },
] as const;

/** Each profile's name as people write it. */
export const profileLabels: Record<ProfileName, string> = {
  commonmark: "CommonMark",
  github: "GitHub",
  obsidian: "Obsidian",
  pandoc: "Pandoc",
  multimarkdown: "MultiMarkdown",
  all: "All",
};

/** The extensions still to build, each with the box that builds it. */
export function unbuilt(): string[] {
  return Object.entries(extensions).flatMap(([name, extension]: [string, Extension]) => (extension.lands ? [`${name} ${extension.lands}`] : []));
}

/** The markdown-it instance for a profile: strict CommonMark plus the profile's built extensions. */
export function createMarkdown(profile: ProfileName, options: { prechecks?: boolean } = {}): MarkdownIt {
  return createMarkdownFor(profile, new Set(profiles[profile]), options);
}

/** A profile's instance with another set of extensions, which is how one extension is tried on or off alone (M24.9). */
export function createMarkdownFor(profile: ProfileName, enabled: ReadonlySet<string>, { prechecks = true }: { prechecks?: boolean } = {}): MarkdownIt {
  const md = new Markdown("commonmark");
  // markdown-it writes an empty block quote as <blockquote></blockquote>; the spec has a newline inside.
  md.renderer.rules.blockquote_open = (tokens, idx, options, _env, self) => {
    const html = self.renderToken(tokens, idx, options);
    return html.endsWith("\n") ? html : `${html}\n`;
  };
  for (const [name, extension] of Object.entries(extensions) as [string, Extension][]) {
    if (enabled.has(name)) extension.apply?.(md, { profile, enabled, prechecks });
  }
  // A ```{=html} block draws as a frame in every flavor (M38.2, D56).
  htmlBlocks(md);
  // A base draws as a view in every flavor, and its source stays beneath for a reader without one (M28.5).
  fence(md, "base", (token) => `<pre class="base-source">${md.utils.escapeHtml(token.content)}</pre>\n`);
  // A sql block's tables draw as a diagram under it in every flavor (M22.1).
  schemaDiagrams(md, erDiagramOf);
  return md;
}
