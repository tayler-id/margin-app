import type { MarkdownIt, StateBlock, StateCore, Token } from "markdown-it";

// GitHub alerts, Obsidian callouts, admonitions and ::: containers all render one markup: a
// `.callout` element whose data-callout names the type, and a title row. A foldable one is a
// <details> with the title as its summary. The preview tells types apart by glyph and word.

interface Callout {
  kind: string;
  /** "" for a plain callout, "-" for folded shut, "+" for folded open. */
  fold: "" | "-" | "+";
}

const githubTypes = new Set(["note", "tip", "important", "warning", "caution"]);
const capitalized = (kind: string) => kind.charAt(0).toUpperCase() + kind.slice(1);
const metaOf = (token: Token | undefined): Callout => (token?.meta as Callout | undefined) ?? { kind: "note", fold: "" };

function renderers(md: MarkdownIt): void {
  if (md.renderer.rules.callout_open) return;
  const escape = md.utils.escapeHtml;
  md.renderer.rules.callout_open = (tokens, idx) => {
    const { kind, fold } = metaOf(tokens[idx]);
    return fold
      ? `<details class="callout" data-callout="${escape(kind)}"${fold === "+" ? " open" : ""}>\n`
      : `<div class="callout" data-callout="${escape(kind)}">\n`;
  };
  md.renderer.rules.callout_title_open = (tokens, idx) => (metaOf(tokens[idx]).fold ? '<summary class="callout-title">' : '<p class="callout-title">');
  md.renderer.rules.callout_title_close = (tokens, idx) => (metaOf(tokens[idx]).fold ? "</summary>\n" : "</p>\n");
  md.renderer.rules.callout_close = (tokens, idx) => (metaOf(tokens[idx]).fold ? "</details>\n" : "</div>\n");
}

function titleTokens(state: StateCore, meta: Callout, title: string, map: [number, number] | null): Token[] {
  const open = new state.Token("callout_title_open", "", 1);
  const inline = new state.Token("inline", "", 0);
  const close = new state.Token("callout_title_close", "", -1);
  Object.assign(open, { meta, block: true });
  Object.assign(close, { meta, block: true });
  Object.assign(inline, { content: title, children: [], map });
  return [open, inline, close];
}

/**
 * A block quote whose first line is `[!type]` becomes a callout. GitHub alerts take only GitHub's
 * five types and nothing after the marker; Obsidian callouts take any type, a `-` or `+` to fold,
 * and a title, which can hold inline Markdown.
 */
export function blockquoteCallouts(md: MarkdownIt, options: { anyType: boolean }): void {
  renderers(md);
  md.core.ruler.after("block", "callouts", (state: StateCore) => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i += 1) {
      const open = tokens[i];
      const inline = tokens[i + 2];
      if (open?.type !== "blockquote_open" || tokens[i + 1]?.type !== "paragraph_open" || inline?.type !== "inline") continue;
      const newline = inline.content.indexOf("\n");
      const first = newline === -1 ? inline.content : inline.content.slice(0, newline);
      const marker = /^\[!([A-Za-z][\w-]*)\]([+-]?)(?:[ \t]+(.*?))?[ \t]*$/.exec(first);
      if (!marker) continue;
      const kind = (marker[1] ?? "").toLowerCase();
      const fold = (marker[2] ?? "") as Callout["fold"];
      const title = marker[3] ?? "";
      if (!options.anyType && (!githubTypes.has(kind) || fold !== "" || title !== "")) continue;
      let depth = 0;
      const close = tokens.slice(i).find((token) => {
        if (token.type === "blockquote_open") depth += 1;
        if (token.type === "blockquote_close") depth -= 1;
        return depth === 0;
      });
      if (!close) continue;
      const meta: Callout = { kind, fold };
      Object.assign(open, { type: "callout_open", meta });
      Object.assign(close, { type: "callout_close", meta });
      const rest = newline === -1 ? "" : inline.content.slice(newline + 1);
      const heading = titleTokens(state, meta, title || capitalized(kind), inline.map);
      if (rest.trim() === "") {
        tokens.splice(i + 1, 3, ...heading);
      } else {
        inline.content = rest;
        tokens.splice(i + 1, 0, ...heading);
      }
    }
  });
}

function pushCallout(state: StateBlock, meta: Callout, title: string, start: number, bodyStart: number, bodyEnd: number, indent: number): void {
  const open = state.push("callout_open", "", 1);
  Object.assign(open, { meta, block: true, map: [start, bodyEnd] });
  if (title !== "") {
    Object.assign(state.push("callout_title_open", "", 1), { meta });
    Object.assign(state.push("inline", "", 0), { content: title, children: [], map: [start, start + 1] });
    Object.assign(state.push("callout_title_close", "", -1), { meta });
  }
  const saved = { parentType: state.parentType, lineMax: state.lineMax, blkIndent: state.blkIndent };
  state.parentType = "admonition" as typeof state.parentType;
  state.lineMax = bodyEnd;
  state.blkIndent = indent;
  state.md.block.tokenize(state, bodyStart, bodyEnd);
  Object.assign(state, saved);
  Object.assign(state.push("callout_close", "", -1), { meta, block: true });
}

/** MkDocs admonitions: `!!! type "Title"`, or `???` folded shut and `???+` folded open, over a body indented four spaces. */
function admonition(state: StateBlock, start: number, end: number, silent: boolean): boolean {
  if (state.sCount[start]! - state.blkIndent >= 4) return false;
  const line = state.src.slice(state.bMarks[start]! + state.tShift[start]!, state.eMarks[start]!);
  const match = /^(!!!|\?\?\?\+?)[ \t]+([A-Za-z][\w-]*)(?:[ \t]+"(.*)")?[ \t]*$/.exec(line);
  if (!match) return false;
  if (silent) return true;
  const indent = state.sCount[start]! + 4;
  let last = start;
  for (let next = start + 1; next < end; next += 1) {
    const blank = state.isEmpty(next);
    if (!blank && state.sCount[next]! < indent) break;
    if (!blank) last = next;
  }
  const kind = (match[2] ?? "").toLowerCase();
  const fold: Callout["fold"] = match[1] === "!!!" ? "" : match[1] === "???+" ? "+" : "-";
  const title = match[3] === undefined || (match[3] === "" && fold !== "") ? capitalized(kind) : match[3];
  pushCallout(state, { kind, fold }, title, start, start + 1, last + 1, indent);
  state.line = last + 1;
  return true;
}

/** `::: type Title` containers, closed by a line of at least as many colons. An unclosed one runs to the end of its parent. */
function container(state: StateBlock, start: number, end: number, silent: boolean): boolean {
  if (state.sCount[start]! - state.blkIndent >= 4) return false;
  const line = state.src.slice(state.bMarks[start]! + state.tShift[start]!, state.eMarks[start]!);
  const match = /^(:{3,})[ \t]*([A-Za-z][\w-]*)(?:[ \t]+(.*?))?[ \t]*$/.exec(line);
  if (!match) return false;
  if (silent) return true;
  const colons = (match[1] ?? ":::").length;
  let next = start + 1;
  let closed = false;
  for (; next < end; next += 1) {
    if (!state.isEmpty(next) && state.sCount[next]! < state.blkIndent) break;
    const text = state.src.slice(state.bMarks[next]! + state.tShift[next]!, state.eMarks[next]!);
    if (state.sCount[next]! - state.blkIndent < 4 && /^:{3,}[ \t]*$/.test(text) && text.trim().length >= colons) {
      closed = true;
      break;
    }
  }
  const kind = (match[2] ?? "").toLowerCase();
  pushCallout(state, { kind, fold: "" }, match[3] ?? capitalized(kind), start, start + 1, next, state.blkIndent);
  state.line = next + (closed ? 1 : 0);
  return true;
}

export function admonitions(md: MarkdownIt): void {
  renderers(md);
  md.block.ruler.after("blockquote", "admonition", admonition);
  md.block.ruler.after("blockquote", "container", container);
}
