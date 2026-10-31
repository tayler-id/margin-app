import type { MarkdownIt, StateBlock, StateCore, StateInline, Token } from "markdown-it";
import { findClose } from "./scan";

// Margin's own rules: wikilinks and embeds, tags, %%comments%%, heading anchors, tables of
// contents and CriticMarkup.

const imageFile = /\.(png|jpe?g|gif|svg|webp|avif|bmp|heic)$/i;

type Wikilink = {
  target: string;
  alias: string;
};

/** `[[Note]]`, `[[Note|alias]]`, `[[Note#Heading]]`, and `![[file]]` embeds. A table cell writes the pipe as `\|`. */
function wikilinkRule(state: StateInline, silent: boolean): boolean {
  const src = state.src;
  const embed = src.charCodeAt(state.pos) === 0x21;
  const open = embed ? state.pos + 1 : state.pos;
  if (!src.startsWith("[[", open)) return false;
  const close = findClose(state, "]]", open + 2);
  if (close === -1) return false;
  const inner = src.slice(open + 2, close);
  if (inner.trim() === "" || /[\n[\]]/.test(inner)) return false;
  if (!silent) {
    const split = inner.search(/\\?\|/);
    const meta: Wikilink = {
      target: (split === -1 ? inner : inner.slice(0, split)).trim(),
      alias: split === -1 ? "" : inner.slice(split).replace(/^\\?\|/, "").trim(),
    };
    state.push(embed ? "wikilink_embed" : "wikilink", "", 0).meta = meta;
  }
  state.pos = close + 2;
  return true;
}

export function wikilinks(md: MarkdownIt): void {
  const escape = md.utils.escapeHtml;
  const label = ({ target, alias }: Wikilink) => alias || target.replace("#", " > ");
  const link = (meta: Wikilink, className: string) => `<a class="${className}" href="#" data-target="${escape(meta.target)}">${escape(label(meta))}</a>`;
  md.inline.ruler.before("link", "wikilink", wikilinkRule);
  md.renderer.rules.wikilink = (tokens, idx) => link(tokens[idx]?.meta as Wikilink, "wikilink");
  md.renderer.rules.wikilink_embed = (tokens, idx) => {
    const meta = tokens[idx]?.meta as Wikilink;
    if (!imageFile.test(meta.target)) return link(meta, "wikilink embed");
    const width = /^\d+$/.test(meta.alias) ? meta.alias : "";
    const src = `margin-file:///${meta.target.split("/").map(encodeURIComponent).join("/")}`;
    return `<img class="embed" src="${escape(src)}" alt="${escape(width || !meta.alias ? meta.target : meta.alias)}"${width ? ` width="${width}"` : ""} />`;
  };
}

/** `#tag` after whitespace or at the start: letters, digits, `_`, `-` and `/`, not only digits. */
function tagRule(state: StateInline, silent: boolean): boolean {
  if (state.src.charCodeAt(state.pos) !== 0x23) return false;
  if (state.pos > 0 && !/\s/u.test(state.src[state.pos - 1] ?? "")) return false;
  const name = /^#([\p{L}\p{N}_\-/]+)/u.exec(state.src.slice(state.pos, state.posMax))?.[1];
  if (!name || /^\d+$/.test(name)) return false;
  if (!silent) state.push("tag", "", 0).meta = { name };
  state.pos += name.length + 1;
  return true;
}

export function tags(md: MarkdownIt): void {
  const escape = md.utils.escapeHtml;
  md.inline.ruler.before("link", "tag", tagRule);
  md.renderer.rules.tag = (tokens, idx) => {
    const name = String(tokens[idx]?.meta?.name ?? "");
    return `<span class="tag" data-tag="${escape(name)}">#${escape(name)}</span>`;
  };
}

/** `%%hidden%%` inside a paragraph renders nothing. */
function commentInline(state: StateInline): boolean {
  if (!state.src.startsWith("%%", state.pos)) return false;
  const close = findClose(state, "%%", state.pos + 2);
  if (close === -1) return false;
  state.pos = close + 2;
  return true;
}

/** Lines from one starting with `%%` to the line holding the closing `%%` render nothing, and an unclosed `%%` hides the rest of its container. Text after a close on the opening line leaves it to the inline rule. */
function commentBlock(state: StateBlock, start: number, end: number, silent: boolean): boolean {
  if (state.sCount[start]! - state.blkIndent >= 4) return false;
  const pos = state.bMarks[start]! + state.tShift[start]!;
  if (!state.src.startsWith("%%", pos)) return false;
  for (let line = start; line < end; line += 1) {
    const from = line === start ? pos + 2 : state.bMarks[line]! + state.tShift[line]!;
    const text = state.src.slice(from, state.eMarks[line]!);
    const close = text.indexOf("%%");
    if (close === -1) continue;
    if (text.slice(close + 2).trim() !== "") return false;
    if (!silent) state.line = line + 1;
    return true;
  }
  if (!silent) state.line = end;
  return true;
}

export function comments(md: MarkdownIt): void {
  md.inline.ruler.before("link", "comment", commentInline);
  md.block.ruler.before("paragraph", "comment", commentBlock);
}

/** A heading's text as the reader sees it: text, code, math, tag names and wikilink labels. */
function textOf(children: Token[]): string {
  return children
    .map((child) => {
      switch (child.type) {
        case "text":
        case "code_inline":
        case "math_inline":
        case "math_display":
          return child.content;
        case "softbreak":
        case "hardbreak":
          return " ";
        case "tag":
          return `#${String(child.meta?.name ?? "")}`;
        case "wikilink": {
          const { target, alias } = child.meta as Wikilink;
          return alias || target.replace("#", " ");
        }
        default:
          return "";
      }
    })
    .join("");
}

/**
 * GitHub's heading slugs: lowercase, punctuation dropped, spaces to hyphens. A taken id, from an
 * earlier heading or a `{#id}`, gets the next free number, and a heading with no slug gets no id.
 */
export function headingAnchors(md: MarkdownIt): void {
  md.core.ruler.push("heading_anchors", (state: StateCore) => {
    const used = new Set(state.tokens.flatMap((token) => (token.type === "heading_open" && token.attrGet("id") !== null ? [String(token.attrGet("id"))] : [])));
    state.tokens.forEach((token, index) => {
      if (token.type !== "heading_open" || token.attrGet("id") !== null) return;
      const base = textOf(state.tokens[index + 1]?.children ?? [])
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
        .replace(/ /g, "-");
      if (base === "") return;
      let id = base;
      for (let n = 1; used.has(id); n += 1) id = `${base}-${n}`;
      used.add(id);
      token.attrSet("id", id);
    });
  });
}

const tocMarkers = new Set(["[TOC]", "[[_TOC_]]", "{{TOC}}"]);

/** A paragraph holding only `[TOC]`, `[[_TOC_]]` or `{{TOC}}` becomes a list of the note's headings. */
export function tableOfContents(md: MarkdownIt): void {
  const escape = md.utils.escapeHtml;
  // Only the first marker expands: every marker lists every heading, so thousands of them made a
  // string longer than the engine allows.
  md.core.ruler.after("block", "toc_marker", (state: StateCore) => {
    for (let i = 0; i < state.tokens.length; i += 1) {
      const inline = state.tokens[i + 1];
      if (state.tokens[i]?.type !== "paragraph_open" || !inline || !tocMarkers.has(inline.content.trim())) continue;
      if (state.tokens.some((token) => token.type === "toc")) break;
      const toc = new state.Token("toc", "nav", 0);
      toc.block = true;
      state.tokens.splice(i, 3, toc);
    }
  });
  md.core.ruler.push("toc_headings", (state: StateCore) => {
    const headings = state.tokens.flatMap((token, index) =>
      token.type === "heading_open" ? [{ level: Number(token.tag.slice(1)), id: String(token.attrGet("id") ?? ""), text: textOf(state.tokens[index + 1]?.children ?? []) }] : [],
    );
    for (const token of state.tokens) if (token.type === "toc") token.meta = { headings };
  });
  md.renderer.rules.toc = (tokens, idx) => {
    const headings = (tokens[idx]?.meta?.headings ?? []) as { level: number; id: string; text: string }[];
    const items = headings
      .filter((h) => h.text.trim() !== "")
      .map((h) => `<li class="toc-${h.level}">${h.id ? `<a href="#${escape(h.id)}">${escape(h.text)}</a>` : escape(h.text)}</li>\n`)
      .join("");
    return `<nav class="toc">\n<ul>\n${items}</ul>\n</nav>\n`;
  };
}

const critic = [
  { open: "{++", close: "++}", tag: "ins" },
  { open: "{--", close: "--}", tag: "del" },
  { open: "{==", close: "==}", tag: "mark" },
  { open: "{>>", close: "<<}", tag: "span" },
  { open: "{~~", close: "~~}", tag: "" },
] as const;

/** Wraps src[from, to) parsed as inline Markdown in `tag`. */
function wrap(state: StateInline, tag: string, from: number, to: number): void {
  const open = state.push(`critic_${tag}_open`, tag, 1);
  if (tag === "span") open.attrs = [["class", "critic-comment"]];
  const saved = { pos: state.pos, posMax: state.posMax };
  state.pos = from;
  state.posMax = to;
  state.md.inline.tokenize(state);
  Object.assign(state, saved);
  state.push(`critic_${tag}_close`, tag, -1);
}

/** CriticMarkup: `{++ ++}` insertion, `{-- --}` deletion, `{~~ ~> ~~}` substitution, `{== ==}` highlight and `{>> <<}` comment. */
function criticRule(state: StateInline, silent: boolean): boolean {
  if (state.src.charCodeAt(state.pos) !== 0x7b) return false;
  const kind = critic.find((k) => state.src.startsWith(k.open, state.pos));
  if (!kind) return false;
  const start = state.pos + 3;
  const end = findClose(state, kind.close, start);
  if (end === -1) return false;
  const arrow = kind.tag === "" ? state.src.indexOf("~>", start) : -1;
  if (kind.tag === "" && (arrow === -1 || arrow > end)) return false;
  if (!silent) {
    if (kind.tag === "") {
      wrap(state, "del", start, arrow);
      wrap(state, "ins", arrow + 2, end);
    } else {
      wrap(state, kind.tag, start, end);
    }
  }
  state.pos = end + 3;
  return true;
}

export function criticMarkup(md: MarkdownIt): void {
  md.inline.ruler.before("link", "critic", criticRule);
}
