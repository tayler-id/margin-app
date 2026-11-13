import type { MarkdownIt, StateInline, Token } from "markdown-it";
import { labelEquations } from "./math";

// Numbered figures and equations, and references to them (M24.15). The labels are the ones
// pandoc-crossref and Quarto document: `{#fig:name}` after an image that stands alone and
// `{#eq:name}` after a displayed equation's closing dollars, with a hyphen for the colon read as
// the same label. `@fig:name` and `@eq:name` in the text refer to them.

const kinds = { fig: "Figure", eq: "Equation" } as const;
type Kind = keyof typeof kinds;

/** A label as an id any HTML reader takes: `fig-name`, whichever spelling the note used. */
const label = /^(fig|eq)[:-]([A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?)$/;
const reference = /^@(fig|eq)[:-]([A-Za-z0-9_](?:[A-Za-z0-9_-]*[A-Za-z0-9_])?)/;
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

function withoutId(token: Token): void {
  token.attrs = (token.attrs ?? []).filter(([name]) => name !== "id");
  if (token.attrs.length === 0) token.attrs = null;
}

export function crossReferences(md: MarkdownIt): void {
  labelEquations(md);
  md.inline.ruler.push("crossref", refer);
  // After markdown-it-attrs has put each `{#id}` on its image or its paragraph.
  md.core.ruler.push("cross_references", (state) => {
    const places = new Map<string, string>();
    const counts = { fig: 0, eq: 0 };
    for (const [index, token] of state.tokens.entries()) {
      if (token.type === "math_block") {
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
  md.renderer.rules.crossref = (tokens, idx) => {
    const token = tokens[idx];
    const reference = token && references.get(token);
    const written = md.utils.escapeHtml(token?.content ?? "");
    // A reference to no label stays as it was written, which shows the writer the slip.
    return reference?.reads === undefined ? written : `<a class="crossref" href="#${reference.label}">${md.utils.escapeHtml(reference.reads)}</a>`;
  };
}
