import type { MarkdownIt, StateCore, StateInline, Token } from "markdown-it";
import { labelEquations } from "./math";

// Numbered figures and equations, and references to them (M24.15). The labels are the ones
// pandoc-crossref and Quarto document: `{#fig:name}` after an image that stands alone and
// `{#eq:name}` after a displayed equation's closing dollars, with a hyphen for the colon read as
// the same label. `@fig:name` and `@eq:name` in the text refer to them.
//
// A table's label (M24.151) is at the end of its caption, which is Pandoc's: a paragraph right
// after the table or right before it that begins `Table:`, `table:` or a colon.

const kinds = { fig: "Figure", eq: "Equation", tbl: "Table" } as const;
type Kind = keyof typeof kinds;

/** A label as an id any HTML reader takes: `fig-name`, whichever spelling the note used. */
const label = /^(fig|eq|tbl)[:-]([A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?)$/;
const reference = /^@(fig|eq|tbl)[:-]([A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?)/;
const wordCharacter = /[\p{L}\p{N}_]/u;
const ownTag = /\\tag\*?\{([^}]*)\}/;

function named(written: string | number | null | undefined, kind: Kind): string | null {
  const match = label.exec(String(written ?? ""));
  return match && match[1] === kind ? `${kind}-${match[2]}` : null;
}

/** The label each reference names and, once every label in the note is known, what the reference reads as. */
interface Reference {
  label: string;
  reads?: string;
}
const references = new WeakMap<Token, Reference>();

/** `@fig:name` or `@eq:name` where a word starts. What it reads as is settled once every label is known. */
function refer(state: StateInline, silent: boolean): boolean {
  if (state.src.charCodeAt(state.pos) !== 0x40) return false;
  if (state.pos > 0 && wordCharacter.test(state.src[state.pos - 1] ?? "")) return false;
  const match = reference.exec(state.src.slice(state.pos, state.posMax));
  if (!match) return false;
  if (!silent) {
    const token = state.push("crossref", "", 0);
    token.content = match[0];
    references.set(token, { label: `${match[1]}-${match[2]}` });
  }
  state.pos += match[0].length;
  return true;
}

/** The one image a paragraph's text holds and nothing else, or null. */
function loneImage(inline: Token): Token | null {
  const held = inline.children ?? [];
  const [only] = held;
  return held.length === 1 && only?.type === "image" ? only : null;
}

const captionStart = /^(?:[Tt]able:|:)\s*/;

interface Caption {
  open: Token;
  inline: Token;
  name: string;
}

/**
 * The paragraph whose opening token is at `at`, when it is a labeled caption that no table has
 * taken. A paragraph right beside a table's own tokens is in the same list item or quote as the table.
 */
function captionAt(tokens: readonly Token[], at: number, taken: ReadonlySet<Token>): Caption | null {
  const [open, inline] = [tokens[at], tokens[at + 1]];
  if (open?.type !== "paragraph_open" || inline?.type !== "inline" || taken.has(open)) return null;
  const name = named(open.attrGet("id"), "tbl");
  const first = inline.children?.[0];
  if (!name || !first || !captionStart.test(first.content)) return null;
  return { open, inline, name };
}

/** The token that holds each numbered table's number, by the opening token of the figure the table is in. */
const tableNumbers = new WeakMap<Token, Token>();

/**
 * Puts each table that has a labeled caption paragraph in a figure, with the caption above it and
 * a place for the number before the caption's words. A caption inside the table would wrap at the
 * table's own width, and a figure's wraps at the text's. A caption after its table is looked for
 * first, so a paragraph between two tables is the first one's, and a table takes one caption.
 */
function captionTables(state: StateCore): void {
  const taken = new Set<Token>();
  const captions = new Map<Token, Caption>();
  const ends = new Set<Token>();
  for (const [index, token] of state.tokens.entries()) {
    if (token.type !== "table_open") continue;
    const end = state.tokens.findIndex((other, at) => at > index && other.type === "table_close");
    const close = state.tokens[end];
    const found = captionAt(state.tokens, end + 1, taken) ?? captionAt(state.tokens, index - 3, taken);
    if (!found || !close) continue;
    taken.add(found.open);
    captions.set(token, found);
    ends.add(close);
  }
  const block = (type: string, tag: string, nesting: 1 | -1): Token => {
    const token = new state.Token(type, tag, nesting);
    token.block = true;
    return token;
  };
  const kept: Token[] = [];
  for (let index = 0; index < state.tokens.length; index += 1) {
    const token = state.tokens[index];
    if (!token) continue;
    if (taken.has(token)) {
      // The paragraph's three tokens. Its text is the figure's caption.
      index += 2;
      continue;
    }
    const caption = captions.get(token);
    if (caption) {
      const figure = block("figure_open", "figure", 1);
      figure.attrSet("class", "table");
      figure.attrSet("id", caption.name);
      // The figure's lines are the table's and the caption's, so the preview knows where its block is in the note.
      const lines = [token.map, caption.open.map].filter((map): map is [number, number] => map !== null);
      if (lines.length > 0) figure.map = [Math.min(...lines.map(([from]) => from)), Math.max(...lines.map(([, to]) => to))];
      const [first, ...rest] = caption.inline.children ?? [];
      if (first) first.content = first.content.replace(captionStart, "");
      const words = [first, ...rest].filter((child): child is Token => child !== undefined);
      const number = new state.Token("table_number", "", 0);
      const colon = new state.Token("text", "", 0);
      colon.content = ": ";
      const worded = words.some((child) => child.type !== "text" || child.content.trim() !== "");
      caption.inline.children = [number, ...(worded ? [colon, ...words] : [])];
      tableNumbers.set(figure, number);
      kept.push(figure, block("figcaption_open", "figcaption", 1), caption.inline, block("figcaption_close", "figcaption", -1));
    }
    kept.push(token);
    if (ends.has(token)) kept.push(block("figure_close", "figure", -1));
  }
  state.tokens = kept;
}

function withoutId(token: Token): void {
  token.attrs = (token.attrs ?? []).filter(([name]) => name !== "id");
  if (token.attrs.length === 0) token.attrs = null;
}

export function crossReferences(md: MarkdownIt): void {
  labelEquations(md);
  md.inline.ruler.push("crossref", refer);
  // After markdown-it-attrs has put each `{#id}` on its image or its paragraph.
  md.core.ruler.push("cross_references", (state) => {
    captionTables(state);
    const places = new Map<string, string>();
    const counts = { fig: 0, eq: 0, tbl: 0 };
    for (const [index, token] of state.tokens.entries()) {
      const number = tableNumbers.get(token);
      if (number) {
        counts.tbl += 1;
        number.content = `${kinds.tbl} ${counts.tbl}`;
        const name = String(token.attrGet("id"));
        if (!places.has(name)) places.set(name, number.content);
      } else if (token.type === "math_block") {
        const name = named(token.attrGet("id"), "eq");
        if (!name) continue;
        token.attrSet("id", name);
        // An equation with a tag of its own keeps it. KaTeX takes one tag for an equation.
        const own = ownTag.exec(token.content)?.[1];
        if (own === undefined) {
          counts.eq += 1;
          token.attrSet("data-number", String(counts.eq));
        }
        if (!places.has(name)) places.set(name, `${kinds.eq} ${own ?? counts.eq}`);
      } else if (token.type === "inline") {
        const image = loneImage(token);
        const paragraph = state.tokens[index - 1];
        // A tight list item's paragraph is not drawn, so its image has no paragraph to become a figure of.
        if (!image || paragraph?.type !== "paragraph_open" || paragraph.hidden) continue;
        const holder = named(image.attrGet("id"), "fig") ? image : named(paragraph.attrGet("id"), "fig") ? paragraph : null;
        const name = named(holder?.attrGet("id"), "fig");
        if (!holder || !name) continue;
        // The figure the preview makes of the image takes the label as its id.
        withoutId(holder);
        counts.fig += 1;
        image.attrSet("data-figure", String(counts.fig));
        image.attrSet("data-label", name);
        if (!places.has(name)) places.set(name, `${kinds.fig} ${counts.fig}`);
      }
    }
    for (const token of state.tokens) {
      for (const child of token.children ?? []) {
        const reference = references.get(child);
        const reads = reference && places.get(reference.label);
        if (reference && reads !== undefined) reference.reads = reads;
      }
    }
  });
  md.renderer.rules.table_number = (tokens, idx) => `<span class="table-number">${tokens[idx]?.content ?? ""}</span>`;
  md.renderer.rules.crossref = (tokens, idx) => {
    const token = tokens[idx];
    const reference = token && references.get(token);
    const written = md.utils.escapeHtml(token?.content ?? "");
    // A reference to no label stays as it was written, which shows the writer the slip.
    return reference?.reads === undefined ? written : `<a class="crossref" href="#${reference.label}">${md.utils.escapeHtml(reference.reads)}</a>`;
  };
}
