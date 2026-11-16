import expand, { extract } from "emmet";
import type { SnippetPart } from "../snippets/parse";

/** How the emmet package reads a fence's language. */
export interface EmmetLanguage {
  readonly type: "markup" | "stylesheet";
  readonly syntax: string;
  /** What must come right before an abbreviation for it to count. */
  readonly prefix?: string;
}

/**
 * The fences Tab expands Emmet in (M39.7). A jsx or tsx block is mostly JavaScript, where Tab
 * after `return` must not write `<return></return>`, so there an abbreviation starts with `<`, as
 * in Emmet's own JSX mode.
 */
const languages: Readonly<Record<string, EmmetLanguage>> = {
  html: { type: "markup", syntax: "html" },
  htm: { type: "markup", syntax: "html" },
  vue: { type: "markup", syntax: "html" },
  xml: { type: "markup", syntax: "xml" },
  svg: { type: "markup", syntax: "xml" },
  jsx: { type: "markup", syntax: "jsx", prefix: "<" },
  tsx: { type: "markup", syntax: "jsx", prefix: "<" },
  css: { type: "stylesheet", syntax: "css" },
  scss: { type: "stylesheet", syntax: "scss" },
  less: { type: "stylesheet", syntax: "less" },
  sass: { type: "stylesheet", syntax: "sass" },
};

export function emmetLanguage(fence: string): EmmetLanguage | null {
  return Object.hasOwn(languages, fence) ? (languages[fence] ?? null) : null;
}

/** An abbreviation on a line, in offsets into the line. */
export interface EmmetFound {
  readonly from: number;
  readonly to: number;
  readonly abbreviation: string;
}

/**
 * How an abbreviation may start. emmet makes a tag of any word, so `10` or `-` would become
 * `<10></10>`, and a CSS selector such as `.card` a property named `.card`. A markup abbreviation
 * may not start with `{`, so Vue's `{{name}}` stays as typed.
 */
const starts: Readonly<Record<EmmetLanguage["type"], RegExp>> = { markup: /^[A-Za-z!.#[(]/, stylesheet: /^-?[A-Za-z@!]/ };

/** The abbreviation that ends at or runs through the caret at `column` of `line`, found by emmet's `extract`. */
export function emmetIn(line: string, column: number, language: EmmetLanguage): EmmetFound | null {
  const found = extract(line, column, { type: language.type, ...(language.prefix ? { prefix: language.prefix } : {}) });
  if (!found || !starts[language.type].test(found.abbreviation)) return null;
  // With a prefix, emmet allows blanks after it, which would read `a < b` as the tag b.
  if (language.prefix && found.location !== found.start + language.prefix.length) return null;
  return { from: found.start, to: found.end, abbreviation: found.abbreviation };
}

/** Marks that wrap each field emmet writes. They come from Unicode's private use area, which no abbreviation holds. */
const open = "\u{F0000}";
const middle = "\u{F0001}";
const close = "\u{F0002}";
const marked = new RegExp(`${open}(\\d+)${middle}([^${close}]*)${close}`, "gu");

/**
 * The abbreviation's expansion as a snippet, its empty places as fields Tab steps through, or null
 * when emmet cannot read it or it holds one of the marks. Each line after the first is indented by
 * `indent` a level, and the snippet engine adds the line's own indent.
 */
export function emmetParts(abbreviation: string, language: EmmetLanguage, indent = "  "): SnippetPart[] | null {
  if (/[\u{F0000}-\u{F0002}]/u.test(abbreviation)) return null;
  let text: string;
  try {
    text = expand(abbreviation, {
      type: language.type,
      syntax: language.syntax,
      options: { "output.field": (index, placeholder) => `${open}${index}${middle}${placeholder}${close}`, "output.indent": indent },
    });
  } catch {
    return null;
  }
  // emmet's CSS snippets, such as @media's, are written with tabs whatever `output.indent` says.
  text = text.replace(/^\t+/gm, (tabs) => indent.repeat(tabs.length));
  const parts: SnippetPart[] = [];
  let at = 0;
  for (const match of text.matchAll(marked)) {
    if (match.index > at) parts.push({ kind: "text", text: text.slice(at, match.index) });
    parts.push({ kind: "field", index: Number(match[1]), default: match[2] ?? "" });
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push({ kind: "text", text: text.slice(at) });
  return parts;
}
