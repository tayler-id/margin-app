import type { Delimiter, MarkdownIt, StateCore, StateInline, Token } from "markdown-it";

/**
 * GFM writes table alignment as an align attribute, and markdown-it and multimd-table write a
 * style, which the preview's sanitizer drops. This swaps the style for the attribute in place, so
 * a MultiMarkdown cell keeps its colspan and rowspan.
 */
export function alignCells(md: MarkdownIt): void {
  md.core.ruler.push("table_align", (state) => {
    for (const token of state.tokens) {
      if ((token.type !== "th_open" && token.type !== "td_open") || !token.attrs) continue;
      token.attrs = token.attrs.map(([name, value]): [string, string] => {
        const align = name === "style" ? /^text-align:(left|center|right)$/.exec(String(value))?.[1] : undefined;
        return align ? ["align", align] : [name, String(value)];
      });
    }
  });
}

export function tableAlign(md: MarkdownIt): void {
  md.enable("table");
  alignCells(md);
}

const tilde = 0x7e;
// A one-tilde run gets its own marker, a private-use code point, so balance_pairs only pairs
// runs of the same length, as GFM requires.
const singleTilde = 0xe07e;

/**
 * GFM strikethrough: a run of two tildes, or of one when `single` is on, opens or closes by the
 * same flanking rules as `*`, and only pairs with a run of the same length. Longer runs are text.
 */
export function strikethrough(md: MarkdownIt, single: boolean): void {
  md.inline.ruler.before("emphasis", "gfm_strikethrough", (state: StateInline, silent: boolean) => {
    if (silent || state.src.charCodeAt(state.pos) !== tilde) return false;
    const scanned = state.scanDelims(state.pos, true);
    // A lone tilde is subscript's in Pandoc and MultiMarkdown, and plain text elsewhere.
    if (scanned.length === 1 && !single) return false;
    const token = state.push("text", "", 0);
    token.content = "~".repeat(scanned.length);
    if (scanned.length === 2 || (scanned.length === 1 && single)) {
      state.delimiters.push({
        marker: scanned.length === 2 ? tilde : singleTilde,
        length: 0,
        token: state.tokens.length - 1,
        end: -1,
        open: scanned.can_open,
        close: scanned.can_close,
      });
    }
    state.pos += scanned.length;
    return true;
  });
  md.inline.ruler2.before("emphasis", "gfm_strikethrough", (state: StateInline) => {
    const pair = (delimiters: Delimiter[]) => {
      for (const opener of delimiters) {
        if ((opener.marker !== tilde && opener.marker !== singleTilde) || opener.end === -1) continue;
        const closer = delimiters[opener.end];
        const open = state.tokens[opener.token];
        const close = closer ? state.tokens[closer.token] : undefined;
        if (!open || !close) continue;
        const markup = opener.marker === tilde ? "~~" : "~";
        Object.assign(open, { type: "s_open", tag: "del", nesting: 1, markup, content: "" });
        Object.assign(close, { type: "s_close", tag: "del", nesting: -1, markup, content: "" });
      }
    };
    pair(state.delimiters);
    for (const meta of state.tokens_meta) if (meta?.delimiters) pair(meta.delimiters);
    return false;
  });
}

/** `[ ]` or `[x]` at the start of a list item's first paragraph becomes a disabled checkbox. */
export function taskLists(md: MarkdownIt): void {
  md.core.ruler.after("inline", "gfm_task_lists", (state: StateCore) => {
    const tokens = state.tokens;
    for (let i = 2; i < tokens.length; i += 1) {
      const inline = tokens[i];
      if (inline?.type !== "inline" || tokens[i - 1]?.type !== "paragraph_open" || tokens[i - 2]?.type !== "list_item_open") continue;
      const first = inline.children?.[0];
      const marker = first?.type === "text" ? /^\[([ xX])\](?=\s|$)/.exec(first.content) : null;
      if (!first || !marker || !inline.children) continue;
      const box = new state.Token("html_inline", "", 0);
      box.content = marker[1] === " " ? '<input type="checkbox" disabled="" />' : '<input type="checkbox" checked="" disabled="" />';
      first.content = first.content.slice(3);
      inline.children.unshift(box);
    }
  });
}

const filteredTags = /<(\/?)(title|textarea|style|xmp|iframe|noembed|noframes|script|plaintext)(?=[\s/>]|$)/gi;

/** The GFM tag filter: raw HTML for these tags renders with its `<` escaped. */
export function tagFilter(md: MarkdownIt): void {
  for (const rule of ["html_block", "html_inline"] as const) {
    md.renderer.rules[rule] = (tokens, idx) => (tokens[idx]?.content ?? "").replace(filteredTags, "&lt;$1$2");
  }
}

// Extended autolinks, ported from cmark-gfm 0.29.0.gfm.13 extensions/autolink.c. The function
// and variable names follow it so the two can be read side by side.

interface Match {
  start: number;
  end: number;
  href: string;
}

const isSpace = (char: string | undefined) => char !== undefined && /\s/u.test(char);
const isAlnum = (char: string | undefined) => char !== undefined && /^[A-Za-z0-9]$/.test(char);
const isAlpha = (char: string | undefined) => char !== undefined && /^[A-Za-z]$/.test(char);

/** cmark's is_valid_hostchar: not whitespace and not punctuation, where every ASCII symbol counts as punctuation. */
function isValidHostchar(text: string, at: number): boolean {
  const code = text.codePointAt(at);
  if (code === undefined) return false;
  const char = String.fromCodePoint(code);
  if (code < 0x80) return isAlnum(char);
  return !/[\s\p{P}]/u.test(char);
}

/** cmark's autolink_delim: trailing punctuation, entity-like endings and unmatched `)` leave the link. */
function autolinkDelim(link: string): number {
  let end = link.indexOf("<");
  if (end === -1) end = link.length;
  while (end > 0) {
    const last = link[end - 1] ?? "";
    if ("?!.,:*_~'\"".includes(last)) {
      end -= 1;
    } else if (last === ";") {
      let k = end - 2;
      while (k > 0 && isAlpha(link[k])) k -= 1;
      end = k < end - 2 && link[k] === "&" ? k : end - 1;
    } else if (last === ")") {
      let opening = 0;
      let closing = 0;
      for (let k = 0; k < end; k += 1) {
        if (link[k] === "(") opening += 1;
        else if (link[k] === ")") closing += 1;
      }
      if (closing <= opening) break;
      end -= 1;
    } else {
      break;
    }
  }
  return end;
}

/** cmark's check_domain: the domain's length from `from`, or 0 when an underscore sits in its last two labels. */
function checkDomain(text: string, from: number, allowShort: boolean): number {
  const size = text.length - from;
  let np = 0;
  let uscore1 = 0;
  let uscore2 = 0;
  let i = 1;
  for (; i < size - 1; i += 1) {
    if (text[from + i] === "\\" && i < size - 2) i += 1;
    const char = text[from + i];
    if (char === "_") {
      uscore2 += 1;
    } else if (char === ".") {
      uscore1 = uscore2;
      uscore2 = 0;
      np += 1;
    } else if (!isValidHostchar(text, from + i) && char !== "-") {
      break;
    }
  }
  if (uscore1 > 0 || uscore2 > 0) return 0;
  return allowShort || np > 0 ? i : 0;
}

function linkEndAfter(text: string, from: number): number {
  let end = from;
  while (end < text.length && !isSpace(text[end]) && text[end] !== "<") end += 1;
  return end;
}

/** cmark's www_match, at a "www." the caller found after whitespace, `*`, `_`, `~` or `(`. */
function wwwMatch(text: string, at: number): Match | null {
  const domain = checkDomain(text, at, false);
  if (domain === 0) return null;
  const length = autolinkDelim(text.slice(at, linkEndAfter(text, at + domain)));
  if (length === 0) return null;
  return { start: at, end: at + length, href: `http://${text.slice(at, at + length)}` };
}

/** cmark's url_match, at a ":" followed by "//", taking the letters before it as the scheme. */
function urlMatch(text: string, colon: number, floor: number): Match | null {
  let start = colon;
  while (start > floor && isAlpha(text[start - 1])) start -= 1;
  const scheme = text.slice(start, colon + 3).toLowerCase();
  if (!["http://", "https://", "ftp://"].includes(scheme) || !isValidHostchar(text, colon + 3)) return null;
  const domain = checkDomain(text, colon + 3, true);
  if (domain === 0) return null;
  const length = autolinkDelim(text.slice(colon, linkEndAfter(text, colon + 3 + domain)));
  if (length === 0) return null;
  return { start, end: colon + length, href: text.slice(start, colon + length) };
}

/** cmark's validate_protocol: `protocol` ends just before the rewound part and starts the text or follows a non-alphanumeric. */
function validateProtocol(protocol: string, text: string, at: number, rewind: number, maxRewind: number): boolean {
  const length = protocol.length;
  if (length > maxRewind - rewind) return false;
  if (text.slice(at - rewind - length, at - rewind) !== protocol) return false;
  if (length === maxRewind - rewind) return true;
  return !isAlnum(text[at - rewind - length - 1]);
}

/** cmark's postprocess_text: email addresses, with an optional mailto: or xmpp: in front. */
function emailMatches(text: string): Match[] {
  const found: Match[] = [];
  let start = 0;
  let offset = 0;
  outer: while (start + offset < text.length) {
    const first = text.indexOf("@", start + offset);
    if (first === -1) break;
    let maxRewind = first - (start + offset);
    let autoMailto = true;
    let isXmpp = false;
    let np = 0;
    for (;;) {
      const at = start + offset + maxRewind;
      let rewind = 0;
      for (; rewind < maxRewind; rewind += 1) {
        const char = text[at - rewind - 1];
        if (isAlnum(char) || (char !== undefined && ".+-_".includes(char))) continue;
        if (char === ":") {
          if (validateProtocol("mailto:", text, at, rewind, maxRewind)) {
            autoMailto = false;
            continue;
          }
          if (validateProtocol("xmpp:", text, at, rewind, maxRewind)) {
            autoMailto = false;
            isXmpp = true;
            continue;
          }
        }
        break;
      }
      if (rewind === 0) {
        offset += maxRewind + 1;
        continue outer;
      }
      const after = text.length - at;
      let linkEnd = 1;
      for (; linkEnd < after; linkEnd += 1) {
        const char = text[at + linkEnd];
        if (isAlnum(char)) continue;
        if (char === "@") {
          offset += maxRewind + 1;
          maxRewind = linkEnd - 1;
          break;
        } else if (char === "." && linkEnd < after - 1 && isAlnum(text[at + linkEnd + 1])) {
          np += 1;
        } else if (char === "/" && isXmpp) {
          continue;
        } else if (char !== "-" && char !== "_") {
          break;
        }
      }
      if (linkEnd < after && text[at + linkEnd] === "@") continue;
      const last = text[at + linkEnd - 1];
      if (linkEnd < 2 || np === 0 || (!isAlpha(last) && last !== ".")) {
        offset += maxRewind + linkEnd;
        continue outer;
      }
      const length = autolinkDelim(text.slice(at, at + linkEnd));
      if (length === 0) {
        offset += maxRewind + 1;
        continue outer;
      }
      const from = at - rewind;
      found.push({ start: from, end: at + length, href: `${autoMailto ? "mailto:" : ""}${text.slice(from, at + length)}` });
      start = at + length;
      offset = 0;
      continue outer;
    }
  }
  return found;
}

/** The character before a text token in the source, as far as www_match needs to know it. */
function charBefore(children: Token[], index: number): string {
  const previous = children[index - 1];
  if (!previous) return "";
  if (previous.type === "text") return previous.content.at(-1) ?? "";
  if (previous.type.startsWith("em_") || previous.type.startsWith("strong_")) return "*";
  if (previous.type.startsWith("s_")) return "~";
  if (previous.type === "softbreak" || previous.type === "hardbreak") return "\n";
  return "x";
}

/** Extended autolinks in text outside links: www and URL matches first, then emails in what is left. */
export function autolinks(md: MarkdownIt): void {
  const encode = md.utils.lib.mdurl.encode;
  md.core.ruler.push("gfm_autolinks", (state: StateCore) => {
    const link = (text: string, match: Match): Token[] => {
      const open = new state.Token("link_open", "a", 1);
      // Percent-encoded, not punycoded, as cmark-gfm writes the href.
      open.attrs = [["href", encode(match.href)]];
      open.markup = "linkify";
      open.info = "auto";
      const label = new state.Token("text", "", 0);
      label.content = text.slice(match.start, match.end);
      const close = new state.Token("link_close", "a", -1);
      close.markup = "linkify";
      close.info = "auto";
      return [open, label, close];
    };
    const plain = (content: string): Token[] => {
      if (content === "") return [];
      const token = new state.Token("text", "", 0);
      token.content = content;
      return [token];
    };
    const withEmails = (content: string): Token[] => {
      const tokens: Token[] = [];
      let at = 0;
      for (const match of emailMatches(content)) {
        tokens.push(...plain(content.slice(at, match.start)), ...link(content, match));
        at = match.end;
      }
      return [...tokens, ...plain(content.slice(at))];
    };
    for (const block of state.tokens) {
      if (block.type !== "inline" || !block.children) continue;
      const children = block.children;
      const result: Token[] = [];
      let insideLink = 0;
      children.forEach((token, index) => {
        if (token.type === "link_open") insideLink += 1;
        if (token.type === "link_close") insideLink = Math.max(0, insideLink - 1);
        if (token.type !== "text" || insideLink > 0) return void result.push(token);
        const text = token.content;
        const before = charBefore(children, index);
        let textStart = 0;
        for (let i = 0; i < text.length; ) {
          const previous = i === 0 ? before : (text[i - 1] ?? "");
          let match: Match | null = null;
          if (text.startsWith("www.", i) && (previous === "" || "*_~(".includes(previous) || isSpace(previous))) match = wwwMatch(text, i);
          else if (text[i] === ":" && text.startsWith("://", i)) match = urlMatch(text, i, textStart);
          if (match) {
            result.push(...withEmails(text.slice(textStart, match.start)), ...link(text, match));
            i = textStart = match.end;
          } else {
            i += 1;
          }
        }
        result.push(...withEmails(text.slice(textStart)));
      });
      block.children = result;
    }
  });
}
