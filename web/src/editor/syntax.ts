/// <reference path="./emoji-data.d.ts" />
import { markdown } from "@codemirror/lang-markdown";
import { commonmarkLanguage } from "@codemirror/lang-markdown";
import type { LanguageSupport } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import {
  Autolink,
  type BlockContext,
  type DelimiterType,
  type InlineContext,
  type Line,
  type MarkdownConfig,
  type MarkdownParser,
  parser,
  Strikethrough,
  Subscript,
  Superscript,
  Table,
  TaskList,
} from "@lezer/markdown";
import shortcodes from "markdown-it-emoji/lib/data/full.mjs";
import { type ExtensionName, type ProfileName, profiles } from "../flavors/names";

// The editor's syntax for each renderer extension, so highlighting matches what the preview
// renders. Each parser follows the delimiters of its renderer rule in web/src/flavors/.

const punctuation = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~\xA1‐-‧]/;
const mark = t.processingInstruction;

function flanking(cx: InlineContext, from: number, to: number): { open: boolean; close: boolean } {
  const before = cx.slice(from - 1, from);
  const after = cx.slice(to, to + 1);
  const spaceBefore = /\s|^$/.test(before);
  const spaceAfter = /\s|^$/.test(after);
  const punctBefore = punctuation.test(before);
  const punctAfter = punctuation.test(after);
  return { open: !spaceAfter && (!punctAfter || spaceBefore || punctBefore), close: !spaceBefore && (!punctBefore || spaceAfter || punctAfter) };
}

/** A span between two doubled characters, like `==x==` and `++x++`, by emphasis flanking rules. */
function doubled(name: string, char: number, style: ReturnType<typeof t.special>): MarkdownConfig {
  const delimiter: DelimiterType = { resolve: name, mark: `${name}Mark` };
  return {
    defineNodes: [{ name, style }, { name: `${name}Mark`, style: mark }],
    parseInline: [
      {
        name,
        parse(cx, next, pos) {
          if (next !== char || cx.char(pos + 1) !== char || cx.char(pos + 2) === char || cx.char(pos - 1) === char) return -1;
          const { open, close } = flanking(cx, pos, pos + 2);
          return cx.addDelimiter(delimiter, pos, pos + 2, open, close);
        },
        after: "Emphasis",
      },
    ],
  };
}

const Highlight = doubled("Highlight", 61, t.special(t.content));
const Inserted = doubled("Insert", 43, t.inserted);

const singleTilde: DelimiterType = { resolve: "Strikethrough", mark: "StrikethroughMark" };
/** `~x~` as strikethrough, for the profiles where it is not subscript. Needs GFM's Strikethrough nodes. */
const SingleTilde: MarkdownConfig = {
  parseInline: [
    {
      name: "SingleTildeStrikethrough",
      parse(cx, next, pos) {
        if (next !== 126 || cx.char(pos + 1) === 126 || cx.char(pos - 1) === 126) return -1;
        const { open, close } = flanking(cx, pos, pos + 1);
        return cx.addDelimiter(singleTilde, pos, pos + 1, open, close);
      },
      after: "Strikethrough",
    },
  ],
};

const isBlank = (code: number) => code === 32 || code === 9 || code === -1;

/** `$...$` by the renderer's rules, `\(...\)`, `\[...\]`, and `$$` blocks. */
const equationLabel = /\s*\{#eq[:-][A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?\}\s*$/;

/** A `$$` block, on one line or from an opening line to a closing one. With `labels`, a label may follow the closing dollars. */
function blockMath(labels: boolean): (cx: BlockContext, line: Line) => boolean {
  const bare = (text: string): string => (labels ? text.replace(equationLabel, "") : text);
  return (cx, line) => {
    if (!line.text.startsWith("$$", line.pos)) return false;
    const first = bare(line.text.slice(line.pos + 2));
    const closing = first.indexOf("$$");
    if (closing !== -1 && first.slice(closing + 2).trim() !== "") return false;
    const from = cx.lineStart + line.pos;
    if (first.trim().endsWith("$$")) return finish(cx, line, "BlockMath", from);
    while (cx.nextLine()) if (bare(line.text.slice(line.pos)).trimEnd().endsWith("$$")) return finish(cx, line, "BlockMath", from);
    cx.addElement(cx.elt("BlockMath", from, cx.prevLineEnd()));
    return true;
  };
}

const MathSyntax: MarkdownConfig = {
  defineNodes: [
    { name: "InlineMath", style: t.monospace },
    { name: "InlineMathMark", style: mark },
    { name: "BlockMath", block: true, style: t.monospace },
  ],
  parseInline: [
    {
      name: "InlineMathBackslash",
      parse(cx, next, pos) {
        const kind = cx.char(pos + 1);
        if (next !== 92 || (kind !== 40 && kind !== 91)) return -1;
        const end = cx.slice(pos + 2, cx.end).indexOf(kind === 40 ? "\\)" : "\\]");
        if (end === -1) return -1;
        const to = pos + end + 4;
        return cx.addElement(cx.elt("InlineMath", pos, to, [cx.elt("InlineMathMark", pos, pos + 2), cx.elt("InlineMathMark", to - 2, to)]));
      },
      before: "Escape",
    },
    {
      name: "InlineMathDollar",
      parse(cx, next, pos) {
        if (next !== 36) return -1;
        if (cx.char(pos + 1) === 36) {
          const close = cx.slice(pos + 2, cx.end).indexOf("$$");
          if (close === -1 || cx.slice(pos + 2, pos + 2 + close).trim() === "") return -1;
          const to = pos + close + 4;
          return cx.addElement(cx.elt("InlineMath", pos, to, [cx.elt("InlineMathMark", pos, pos + 2), cx.elt("InlineMathMark", to - 2, to)]));
        }
        if (isBlank(cx.char(pos + 1))) return -1;
        for (let end = pos + 1; end < cx.end; end += 1) {
          const code = cx.char(end);
          if (code === 92) {
            end += 1;
            continue;
          }
          if (code !== 36) continue;
          const following = cx.char(end + 1);
          if (isBlank(cx.char(end - 1)) || (following >= 48 && following <= 57)) return -1;
          return cx.addElement(cx.elt("InlineMath", pos, end + 1, [cx.elt("InlineMathMark", pos, pos + 1), cx.elt("InlineMathMark", end, end + 1)]));
        }
        return -1;
      },
      before: "Emphasis",
    },
  ],
  parseBlock: [{ name: "BlockMath", parse: blockMath(false), before: "LinkReference" }],
};

/**
 * Where labels are read (M24.15), a displayed equation's closing dollars may be followed by its
 * label, as the renderer's rule in `flavors/math.ts` has it. This takes BlockMath's place by its name.
 */
const LabeledMath: MarkdownConfig = {
  parseBlock: [{ name: "BlockMath", parse: blockMath(true), before: "LinkReference" }],
};

/** Adds a block node from `from` to the end of the current line and moves past it. */
function finish(cx: BlockContext, line: Line, name: string, from: number, children: ReturnType<BlockContext["elt"]>[] = []): true {
  const to = cx.lineStart + line.text.length;
  cx.nextLine();
  cx.addElement(cx.elt(name, from, to, children));
  return true;
}

/** `[[Note]]`, `[[Note|alias]]` and `![[file]]`. */
const WikiLinks: MarkdownConfig = {
  defineNodes: [{ name: "WikiLink", style: t.link }, { name: "WikiLinkMark", style: mark }],
  parseInline: [
    {
      name: "WikiLink",
      parse(cx, next, pos) {
        const open = next === 33 ? pos + 1 : pos;
        if (cx.char(open) !== 91 || cx.char(open + 1) !== 91) return -1;
        const end = cx.slice(open + 2, cx.end).indexOf("]]");
        const inner = cx.slice(open + 2, open + 2 + end);
        if (end <= 0 || /[\n[\]]/.test(inner) || inner.trim() === "") return -1;
        const to = open + end + 4;
        return cx.addElement(cx.elt("WikiLink", pos, to, [cx.elt("WikiLinkMark", pos, open + 2), cx.elt("WikiLinkMark", to - 2, to)]));
      },
      before: "Link",
    },
  ],
};

/** `[^label]` references, `^[text]` inline footnotes, and `[^label]:` definitions. */
const Footnotes: MarkdownConfig = {
  defineNodes: [
    { name: "FootnoteReference", style: t.labelName },
    { name: "InlineFootnote", style: t.labelName },
    { name: "FootnoteDefinition", block: true, style: t.labelName },
  ],
  parseInline: [
    {
      name: "FootnoteReference",
      parse(cx, next, pos) {
        if (next !== 91 || cx.char(pos + 1) !== 94) return -1;
        const label = /^\[\^[^\]\s]+\]/.exec(cx.slice(pos, cx.end))?.[0];
        return label ? cx.addElement(cx.elt("FootnoteReference", pos, pos + label.length)) : -1;
      },
      before: "Link",
    },
    {
      name: "InlineFootnote",
      parse(cx, next, pos) {
        if (next !== 94 || cx.char(pos + 1) !== 91) return -1;
        const end = cx.slice(pos + 2, cx.end).indexOf("]");
        return end > 0 ? cx.addElement(cx.elt("InlineFootnote", pos, pos + end + 3)) : -1;
      },
      before: "Link",
    },
  ],
  parseBlock: [
    {
      name: "FootnoteDefinition",
      parse(cx, line) {
        if (!/^\[\^[^\]\s]+\]:/.test(line.text.slice(line.pos))) return false;
        return finish(cx, line, "FootnoteDefinition", cx.lineStart + line.pos);
      },
      before: "LinkReference",
    },
  ],
};

/** Whether a line equal to `fence` follows the first line of the document. */
function closes(cx: BlockContext, fence: string, from: number): boolean {
  // The renderer takes front matter only when it closes, so the editor looks ahead before it
  // consumes a line. BlockContext keeps its document in a field its types mark internal.
  const input = (cx as unknown as { input?: { read(from: number, to: number): string; length: number } }).input;
  if (!input) return false;
  const rest = input.read(from, input.length);
  for (let at = rest.indexOf(`\n${fence}`); at !== -1; at = rest.indexOf(`\n${fence}`, at + 1)) {
    const end = rest.indexOf("\n", at + 1);
    if (rest.slice(at + 1 + fence.length, end === -1 ? rest.length : end).trim() === "") return true;
  }
  return false;
}

/** YAML between `---` lines or TOML between `+++` lines, at the top of the note only, and only when it closes. */
const FrontMatter: MarkdownConfig = {
  defineNodes: [{ name: "FrontMatter", block: true, style: t.meta }],
  parseBlock: [
    {
      name: "FrontMatter",
      parse(cx, line) {
        const fence = line.text.trimEnd();
        if (cx.lineStart !== 0 || (fence !== "---" && fence !== "+++") || !closes(cx, fence, line.text.length)) return false;
        while (cx.nextLine()) if (line.text.trimEnd() === fence) return finish(cx, line, "FrontMatter", 0);
        return false;
      },
      before: "LinkReference",
    },
  ],
};

const githubTypes = new Set(["note", "tip", "important", "warning", "caution"]);
const CalloutNodes: MarkdownConfig = { defineNodes: [{ name: "Callout", block: true, style: t.strong }, { name: "CalloutMark", style: mark }] };

/** The `[!type]` line that opens a callout inside a block quote. GitHub takes its five types, alone. */
function calloutLine(anyType: boolean): MarkdownConfig {
  return {
    parseBlock: [
      {
        name: anyType ? "Callout" : "GitHubAlert",
        parse(cx, line) {
          if (cx.parentType().name !== "Blockquote") return false;
          const match = /^\[!([A-Za-z][\w-]*)\]([+-]?)(?:[ \t]+(.*))?$/.exec(line.text.slice(line.pos).trimEnd());
          if (!match) return false;
          if (!anyType && (!githubTypes.has((match[1] ?? "").toLowerCase()) || match[2] || match[3])) return false;
          const from = cx.lineStart + line.pos;
          return finish(cx, line, "Callout", from, [cx.elt("CalloutMark", from, from + (match[1] ?? "").length + 3 + (match[2] ?? "").length)]);
        },
        before: "LinkReference",
      },
    ],
  };
}

const critic = [
  ["{++", "++}", "CriticInsert"],
  ["{--", "--}", "CriticDelete"],
  ["{==", "==}", "CriticHighlight"],
  ["{>>", "<<}", "CriticComment"],
  ["{~~", "~~}", "CriticSubstitute"],
] as const;

const CriticMarkup: MarkdownConfig = {
  defineNodes: [
    { name: "CriticInsert", style: t.inserted },
    { name: "CriticDelete", style: t.deleted },
    { name: "CriticHighlight", style: t.special(t.content) },
    { name: "CriticComment", style: t.comment },
    { name: "CriticSubstitute", style: t.changed },
    { name: "CriticMark", style: mark },
  ],
  parseInline: [
    {
      name: "CriticMarkup",
      parse(cx, next, pos) {
        if (next !== 123) return -1;
        const kind = critic.find(([open]) => cx.slice(pos, pos + 3) === open);
        const end = kind ? cx.slice(pos + 3, cx.end).indexOf(kind[1]) : -1;
        if (!kind || end === -1) return -1;
        const to = pos + end + 6;
        if (kind[2] === "CriticSubstitute" && !cx.slice(pos + 3, to - 3).includes("~>")) return -1;
        return cx.addElement(cx.elt(kind[2], pos, to, [cx.elt("CriticMark", pos, pos + 3), cx.elt("CriticMark", to - 3, to)]));
      },
      before: "Emphasis",
    },
  ],
};

const admonitionLine = (line: Line) =>
  /^(?:(?:!!!|\?\?\?\+?)[ \t]+[A-Za-z][\w-]*(?:[ \t]+".*")?|:{3,}(?:[ \t]*[A-Za-z][\w-]*(?:[ \t]+.*)?)?)$/.test(line.text.slice(line.pos).trimEnd());

/** The marker lines of `!!!` and `???` admonitions and `:::` containers, which end a paragraph above them. */
const Admonitions: MarkdownConfig = {
  defineNodes: [{ name: "AdmonitionMark", block: true, style: mark }],
  parseBlock: [
    {
      name: "Admonition",
      parse: (cx, line) => admonitionLine(line) && finish(cx, line, "AdmonitionMark", cx.lineStart + line.pos),
      endLeaf: (_cx, line) => admonitionLine(line),
      before: "LinkReference",
    },
  ],
};

/** `#tag` after whitespace: letters, digits, `_`, `-` and `/`, not only digits. */
const Tags: MarkdownConfig = {
  defineNodes: [{ name: "Tag", style: t.special(t.string) }],
  parseInline: [
    {
      name: "Tag",
      parse(cx, next, pos) {
        if (next !== 35 || (pos > cx.offset && !/\s/.test(cx.slice(pos - 1, pos)))) return -1;
        const name = /^#([\p{L}\p{N}_\-/]+)/u.exec(cx.slice(pos, cx.end))?.[1];
        return name && !/^\d+$/.test(name) ? cx.addElement(cx.elt("Tag", pos, pos + name.length + 1)) : -1;
      },
      before: "Link",
    },
  ],
};

/** `%%hidden%%` in a line, and `%%` blocks that close on a later line. */
const Comments: MarkdownConfig = {
  defineNodes: [{ name: "Comment", style: t.comment }, { name: "CommentBlock", block: true, style: t.comment }],
  parseInline: [
    {
      name: "Comment",
      parse(cx, next, pos) {
        if (next !== 37 || cx.char(pos + 1) !== 37) return -1;
        const end = cx.slice(pos + 2, cx.end).indexOf("%%");
        return end === -1 ? -1 : cx.addElement(cx.elt("Comment", pos, pos + end + 4));
      },
      before: "Emphasis",
    },
  ],
  parseBlock: [
    {
      name: "CommentBlock",
      parse(cx, line) {
        const first = line.text.slice(line.pos);
        if (!first.startsWith("%%") || first.slice(2).includes("%%")) return false;
        const from = cx.lineStart + line.pos;
        while (cx.nextLine()) if (line.text.includes("%%")) return finish(cx, line, "CommentBlock", from);
        cx.addElement(cx.elt("CommentBlock", from, cx.prevLineEnd()));
        return true;
      },
      before: "LinkReference",
    },
  ],
};

const definitionLine = (line: Line) => line.next === 58 && /^:[ \t]/.test(line.text.slice(line.pos));

/** `:name:` for a shortcode markdown-it-emoji knows, which is what the renderer replaces. */
const EmojiShortcodes: MarkdownConfig = {
  defineNodes: [{ name: "Emoji", style: t.character }],
  parseInline: [
    {
      name: "Emoji",
      parse(cx, next, pos) {
        if (next !== 58) return -1;
        const name = /^:([\w+-]+):/.exec(cx.slice(pos, cx.end))?.[1];
        return name && Object.hasOwn(shortcodes, name) ? cx.addElement(cx.elt("Emoji", pos, pos + name.length + 2)) : -1;
      },
    },
  ],
};

/** `: Definition` lines, which end the term's paragraph. */
const DefinitionLists: MarkdownConfig = {
  defineNodes: [{ name: "Definition", block: true }, { name: "DefinitionMark", style: mark }],
  parseBlock: [
    {
      name: "Definition",
      parse(cx, line) {
        if (!definitionLine(line)) return false;
        const from = cx.lineStart + line.pos;
        return finish(cx, line, "Definition", from, [cx.elt("DefinitionMark", from, from + 1)]);
      },
      endLeaf: (_cx, line) => definitionLine(line),
      before: "LinkReference",
    },
  ],
};

/** `*[HTML]: Hyper Text Markup Language` lines. */
const Abbreviations: MarkdownConfig = {
  defineNodes: [{ name: "Abbreviation", block: true, style: t.meta }],
  parseBlock: [
    {
      name: "Abbreviation",
      parse(cx, line) {
        if (!/^\*\[[^\]]+\]:/.test(line.text.slice(line.pos))) return false;
        return finish(cx, line, "Abbreviation", cx.lineStart + line.pos);
      },
      before: "LinkReference",
    },
  ],
};

/** `{#id .class key=value}`. */
const Attributes: MarkdownConfig = {
  defineNodes: [{ name: "Attributes", style: t.meta }],
  parseInline: [
    {
      name: "Attributes",
      parse(cx, next, pos) {
        if (next !== 123) return -1;
        const attrs = /^\{(?:[#.][\w-]+|[\w-]+=\S+?)(?:\s+(?:[#.][\w-]+|[\w-]+=\S+?))*\}/.exec(cx.slice(pos, cx.end))?.[0];
        return attrs ? cx.addElement(cx.elt("Attributes", pos, pos + attrs.length)) : -1;
      },
      before: "Emphasis",
    },
  ],
};

/** A line of only `[TOC]`, `[[_TOC_]]` or `{{TOC}}`. */
const TableOfContents: MarkdownConfig = {
  defineNodes: [{ name: "TableOfContents", block: true, style: t.meta }],
  parseBlock: [
    {
      name: "TableOfContents",
      parse(cx, line) {
        if (!["[TOC]", "[[_TOC_]]", "{{TOC}}"].includes(line.text.slice(line.pos).trimEnd())) return false;
        return finish(cx, line, "TableOfContents", cx.lineStart + line.pos);
      },
      before: "LinkReference",
    },
  ],
};

export type EditorSyntax = readonly MarkdownConfig[] | "commonmark" | "none";

/**
 * Each renderer extension's editor counterpart: Lezer configs, "commonmark" when CommonMark's own
 * parser already covers its syntax, or "none" when it has no syntax of its own.
 */
export const editorSyntax: Record<ExtensionName, EditorSyntax> = {
  core: "commonmark",
  tables: [Table],
  mmdTables: [Table],
  strikethrough: [Strikethrough],
  singleTildeStrikethrough: [Strikethrough, SingleTilde],
  taskLists: [TaskList],
  autolinks: [Autolink],
  rawHtml: "commonmark",
  footnotes: [Footnotes],
  frontMatter: [FrontMatter],
  math: [MathSyntax],
  mermaid: "commonmark",
  codeHighlight: "commonmark",
  githubAlerts: [CalloutNodes, calloutLine(false)],
  callouts: [CalloutNodes, calloutLine(true)],
  admonitions: [Admonitions],
  wikilinks: [WikiLinks],
  tags: [Tags],
  comments: [Comments],
  highlight: [Highlight],
  superscript: [Superscript],
  subscript: [Subscript],
  definitionLists: [DefinitionLists],
  abbreviations: [Abbreviations],
  inserted: [Inserted],
  emoji: [EmojiShortcodes],
  attributes: [Attributes],
  crossReferences: [LabeledMath],
  // A conditional section's fence lines stay text in the editor (M24.48).
  conditional: [],
  headingAnchors: "none",
  toc: [TableOfContents],
  breaks: "none",
  typographer: "none",
  criticMarkup: [CriticMarkup],
};

function configs(profile: ProfileName): MarkdownConfig[] {
  const found = new Set<MarkdownConfig>();
  for (const name of profiles[profile]) {
    const syntax = editorSyntax[name];
    if (typeof syntax !== "string") for (const config of syntax) found.add(config);
  }
  return [...found];
}

/** The Lezer Markdown parser for a profile: CommonMark plus the editor syntax of its extensions. */
export function editorParser(profile: ProfileName): MarkdownParser {
  return parser.configure(configs(profile));
}

/** The CodeMirror language for a profile, so highlighting follows the same extensions as the preview. */
export function editorLanguage(profile: ProfileName): LanguageSupport {
  // Enter, Backspace and Tab come from the command table's Lists rows, and URL paste from urlPaste in paste.ts.
  return markdown({ base: commonmarkLanguage, extensions: configs(profile), addKeymap: false, pasteURLAsLink: false });
}
