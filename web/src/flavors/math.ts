import type { MarkdownIt, StateBlock, StateInline, Token } from "markdown-it";
import { findClose } from "./scan";

// Math, after @vscode/markdown-it-katex's delimiter rules. That package imports KaTeX when it
// loads, so this rule only marks the TeX up and the preview's post-render pass loads KaTeX.

/** A `$` opens before a non-space and closes after one, never right before a digit, so "$5 and $10" stays text. */
function delimiter(src: string, pos: number): { open: boolean; close: boolean } {
  const before = pos > 0 ? src.charCodeAt(pos - 1) : -1;
  const after = pos + 1 < src.length ? src.charCodeAt(pos + 1) : -1;
  const isBlank = (code: number) => code === 0x20 || code === 0x09;
  return { open: !isBlank(after), close: !isBlank(before) && !(after >= 0x30 && after <= 0x39) };
}

function literal(state: StateInline, silent: boolean, text: string, pos: number): boolean {
  if (!silent) state.pending += text;
  state.pos = pos;
  return true;
}

/** `$$...$$` inside a paragraph, displayed. */
function doubleDollars(state: StateInline, silent: boolean): boolean {
  const start = state.pos + 2;
  let close = start;
  for (;;) {
    close = findClose(state, "$$", close);
    if (close === -1) return literal(state, silent, "$$", start);
    let before = close - 1;
    while (state.src[before] === "\\") before -= 1;
    if ((close - before) % 2 === 1) break;
    close += 1;
  }
  if (state.src.slice(start, close).trim() === "") return literal(state, silent, "$$", start);
  if (!silent) {
    const token = state.push("math_display", "math", 0);
    token.markup = "$$";
    token.content = state.src.slice(start, close);
  }
  state.pos = close + 2;
  return true;
}

/** `$...$`, and `$$...$$` through doubleDollars. */
function dollars(state: StateInline, silent: boolean): boolean {
  if (state.src[state.pos] !== "$") return false;
  if (state.src[state.pos + 1] === "$") return doubleDollars(state, silent);
  const start = state.pos + 1;
  if (!delimiter(state.src, state.pos).open) return literal(state, silent, "$", start);
  let match = start;
  for (;;) {
    match = state.src.indexOf("$", match);
    if (match === -1 || match >= state.posMax) return literal(state, silent, "$", start);
    let before = match - 1;
    while (state.src[before] === "\\") before -= 1;
    if ((match - before) % 2 === 1) break;
    match += 1;
  }
  if (!delimiter(state.src, match).close) return literal(state, silent, "$", start);
  if (!silent) {
    const token = state.push("math_inline", "math", 0);
    token.markup = "$";
    token.content = state.src.slice(start, match);
  }
  state.pos = match + 1;
  return true;
}

/** `\(...\)` inline and `\[...\]` displayed, inside a paragraph. */
function backslashes(state: StateInline, silent: boolean): boolean {
  const src = state.src;
  if (src.charCodeAt(state.pos) !== 0x5c) return false;
  const kind = src[state.pos + 1];
  if (kind !== "(" && kind !== "[") return false;
  const end = findClose(state, kind === "(" ? "\\)" : "\\]", state.pos + 2);
  if (end === -1) return false;
  if (!silent) {
    const token = state.push(kind === "(" ? "math_inline" : "math_display", "math", 0);
    token.markup = `\\${kind}`;
    token.content = src.slice(state.pos + 2, end);
  }
  state.pos = end + 2;
  return true;
}

/** `$$` lines: on one line, or opening and closing lines with the TeX between. An unclosed one runs to the end of its container, as an unclosed code fence does. */
function block(state: StateBlock, start: number, end: number, silent: boolean): boolean {
  if (state.sCount[start]! - state.blkIndent >= 4) return false;
  const pos = state.bMarks[start]! + state.tShift[start]!;
  const max = state.eMarks[start]!;
  if (!state.src.startsWith("$$", pos)) return false;
  const first = state.src.slice(pos + 2, max);
  // `$$x$$` followed by text on the same line is displayed math inside a paragraph, not a block.
  const closing = first.indexOf("$$");
  if (closing !== -1 && first.slice(closing + 2).trim() !== "") return false;
  let content: string;
  let next = start;
  if (first.trim().endsWith("$$")) {
    content = first.trim().slice(0, -2);
  } else {
    let found = false;
    let last = "";
    for (next = start + 1; next < end; next += 1) {
      const lineStart = state.bMarks[next]! + state.tShift[next]!;
      const lineEnd = state.eMarks[next]!;
      if (lineStart < lineEnd && state.sCount[next]! < state.blkIndent) break;
      const line = state.src.slice(lineStart, lineEnd);
      if (line.trim().endsWith("$$")) {
        last = line.slice(0, line.lastIndexOf("$$"));
        found = true;
        break;
      }
    }
    content = `${first}\n${state.getLines(start + 1, next, state.blkIndent, true)}${last}`;
    // Unclosed: the block ends where the scan stopped, at the container's end or a dedent.
    if (!found) next -= 1;
  }
  if (silent) return true;
  state.line = next + 1;
  const token = state.push("math_block", "math", 0);
  token.block = true;
  token.content = content.trim();
  token.map = [start, state.line];
  token.markup = "$$";
  return true;
}

/** Renders fenced code whose info string starts with `language` through `render`, and other fences as before. */
export function fence(md: MarkdownIt, language: string, render: (token: Token) => string): void {
  const previous = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    if (token && token.info.trim().split(/\s+/)[0] === language) return render(token);
    return previous ? previous(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options);
  };
}

/** Marks math up as `.math-inline` and `.math-display` elements holding the escaped TeX. */
export function math(md: MarkdownIt): void {
  const escape = md.utils.escapeHtml;
  md.inline.ruler.before("escape", "math_backslashes", backslashes);
  md.inline.ruler.after("escape", "math_dollars", dollars);
  md.block.ruler.after("blockquote", "math_block", block, { alt: ["paragraph", "reference", "blockquote", "list"] });
  md.renderer.rules.math_inline = (tokens, idx) => `<span class="math-inline">${escape(tokens[idx]?.content ?? "")}</span>`;
  md.renderer.rules.math_display = (tokens, idx) => `<span class="math-display">${escape(tokens[idx]?.content ?? "")}</span>`;
  md.renderer.rules.math_block = (tokens, idx) => `<div class="math-display">${escape(tokens[idx]?.content ?? "")}</div>\n`;
  fence(md, "math", (token) => `<div class="math-display">${escape(token.content.trim())}</div>\n`);
}

/** Mermaid's own default for `maxTextSize`. Given more, it draws a box that says so in place of the diagram. */
const diagramTextLimit = 50000;

/**
 * Puts a sql block's entity-relationship diagram under it (M22.1), as a `pre.mermaid` the
 * post-render pass draws like any other. `diagram` reads the block's SQL alone and gives null
 * when it holds no table, so the block is drawn again from its own text and nothing else. A
 * schema whose diagram text is past Mermaid's limit gets one line that says so (M22.F1).
 */
export function schemaDiagrams(md: MarkdownIt, diagram: (sql: string) => string | null): void {
  const previous = md.renderer.rules.fence;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const html = previous ? previous(tokens, idx, options, env, self) : self.renderToken(tokens, idx, options);
    const token = tokens[idx];
    if (!token || token.info.trim().split(/\s+/)[0]?.toLowerCase() !== "sql") return html;
    const text = diagram(token.content);
    if (text === null) return html;
    if (text.length > diagramTextLimit) return `${html}<p class="schema-diagram-note">This schema is too large to draw as a diagram.</p>\n`;
    return `${html}<pre class="mermaid schema-diagram">${md.utils.escapeHtml(text)}</pre>\n`;
  };
}

/** Marks a ```mermaid block up as `pre.mermaid`, which the post-render pass turns into a diagram. */
export function mermaid(md: MarkdownIt): void {
  fence(md, "mermaid", (token) => `<pre class="mermaid">${md.utils.escapeHtml(token.content)}</pre>\n`);
}
