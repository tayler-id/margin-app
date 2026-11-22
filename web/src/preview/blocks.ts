import { Idiomorph } from "idiomorph";
import type { MarkdownIt } from "markdown-it";

// The preview renders a note as top-level blocks, so an edit re-sanitizes, re-parses and morphs
// only the blocks whose HTML changed, and every other block keeps its nodes, with the math, code
// and diagrams already drawn in them.

const voidTags = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const opaque = /<(?:!|\?|\/?(?:script|style|textarea|title|xmp|iframe|noembed|noframes|noscript|plaintext|template|svg|math|frameset)\b)/i;
const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)(?:[^>"']|"[^"]*"|'[^']*')*?(\/?)>/g;

/**
 * Follows the raw tags in `html` on `open`. Returns false for markup whose effect on later
 * blocks this scan cannot predict: comments, raw-text and foreign elements, a close that does
 * not match the last open tag, which also catches tags the parser closes on its own, or a `<`
 * it cannot read as a tag.
 */
function follow(html: string, open: string[]): boolean {
  if (opaque.test(html)) return false;
  let tags = 0;
  for (const [, close, name = "", selfClosing] of html.matchAll(tag)) {
    tags += 1;
    const lower = name.toLowerCase();
    if (voidTags.has(lower)) continue;
    if (close) {
      if (open.at(-1) !== lower) return false;
      open.pop();
    } else if (!selfClosing) open.push(lower);
  }
  return tags === (html.match(/<[a-zA-Z/]/g)?.length ?? 0);
}

/** A top-level token group: one block-level element of the note, or a run of raw HTML. */
interface Group {
  html: string;
  /** The raw HTML its tokens carry, for the tag scan. */
  raw: string[];
  /** Its source lines, start inclusive and end exclusive, if its first token has a source map. */
  lines: [number, number] | undefined;
  /** It holds a heading, whose id and table-of-contents entry depend on every other heading. */
  heading: boolean;
}

/**
 * Parses `src` into top-level groups whose HTML joins to exactly `md.render(src)`, with the
 * renderer's own loop run token by token. `global` is true when the note defines link
 * references, footnotes or abbreviations, which reach every block.
 */
function parseGroups(md: MarkdownIt, src: string, sourceLines: boolean): { groups: Group[]; global: boolean } {
  const env: Record<string, unknown> = {};
  const tokens = md.parse(src, env);
  const { renderer, options } = md;
  const groups: Group[] = [];
  let group: Group = { html: "", raw: [], lines: undefined, heading: false };
  let depth = 0;
  for (const [index, token] of tokens.entries()) {
    if (depth === 0) group.lines = token.map ? [token.map[0], token.map[1]] : undefined;
    const start = group.lines?.[0];
    if (sourceLines && token.block && token.map && token.nesting !== -1 && start !== undefined) token.attrSet("data-source-line", String(token.map[0] - start));
    const rule = renderer.rules[token.type];
    if (token.type === "inline") group.html += renderer.renderInline(token.children ?? [], options, env);
    else if (rule) group.html += rule(tokens, index, options, env, renderer);
    else group.html += renderer.renderToken(tokens, index, options);
    if (token.type === "html_block") group.raw.push(token.content);
    for (const child of token.children ?? []) if (child.type === "html_inline") group.raw.push(child.content);
    if (token.type === "heading_open") group.heading = true;
    depth += token.nesting;
    if (depth === 0) {
      groups.push(group);
      group = { html: "", raw: [], lines: undefined, heading: false };
    }
  }
  return { groups, global: Object.keys(env).length > 0 };
}

/**
 * A preview block: HTML that parses on its own to the nodes it has inside the whole note, and
 * the 0-based source line it starts on. Its elements' `data-source-line` counts from that line, so
 * the HTML stays the same when lines above it come or go.
 */
export interface Block {
  html: string;
  line: number | undefined;
}

const sourceLine = / data-source-line="(\d+)"/g;

function joinRun(run: readonly Group[]): Block {
  const line = run.find((group) => group.lines)?.lines?.[0];
  const html = run
    .map((group) => {
      const from = group.lines?.[0];
      if (line === undefined || from === undefined || from === line) return group.html;
      return group.html.replace(sourceLine, (_, offset: string) => ` data-source-line="${Number(offset) + from - line}"`);
    })
    .join("");
  return { html, line };
}

/**
 * Joins groups into blocks that each parse on their own to the nodes they have inside the whole
 * note. A group that opens raw HTML it does not close takes the groups after it until the tag
 * closes. Raw HTML the scan cannot follow joins the block before it and every block after it.
 */
function mergeBlocks(groups: readonly Group[]): Block[] {
  const runs: Group[][] = [];
  const open: string[] = [];
  let pending: Group[] = [];
  let toEnd = false;
  for (const group of groups) {
    pending.push(group);
    if (!toEnd) {
      toEnd = !group.raw.every((html) => follow(html, open));
      // DOMPurify drops the whitespace after a comment that starts its input, so the run to
      // the end takes the block before it too, and a comment never starts a block.
      if (toEnd) pending = [...(runs.pop() ?? []), ...pending];
    }
    if (!toEnd && open.length === 0 && pending.some((part) => part.html !== "")) {
      runs.push(pending);
      pending = [];
    }
  }
  if (pending.some((part) => part.html !== "")) runs.push(pending);
  return runs.map(joinRun);
}

/** Renders `src` as blocks whose HTML joins to exactly `md.render(src)`, each of which parses on its own as it does inside the whole note. */
export function renderBlocks(md: MarkdownIt, src: string): string[] {
  return mergeBlocks(parseGroups(md, src, false).groups).map((block) => block.html);
}

/** The preview's blocks for `src` from a full parse, with source lines, as `BlockRenderer` gives them. */
export function previewBlocks(md: MarkdownIt, src: string): Block[] {
  return mergeBlocks(parseGroups(md, src, true).groups);
}

function sameGroup(a: Group | undefined, b: Group | undefined, shift: number): boolean {
  return a !== undefined && b !== undefined && a.html === b.html && a.lines !== undefined && b.lines !== undefined && a.lines[0] + shift === b.lines[0] && a.lines[1] + shift === b.lines[1];
}

/**
 * Renders a note again and again as it changes, as `renderBlocks` would. An edit re-parses only
 * the groups it touched plus one on each side, and keeps that window when both outer groups come
 * out as they were, which shows nothing inside reached past them. A note with link references,
 * footnotes, abbreviations, a table of contents or front matter, an edit to a heading, or a window
 * that fails that check takes a full parse.
 */
export class BlockRenderer {
  private lines: string[] = [];
  private groups: Group[] = [];
  private windowed = false;
  /** How the last render went, for tests. */
  path: "unchanged" | "window" | "full" = "full";

  constructor(private readonly md: MarkdownIt) {}

  render(src: string): Block[] {
    const lines = src.split("\n");
    const updated = this.windowed ? this.window(lines) : undefined;
    if (updated) {
      this.path = updated === this.groups ? "unchanged" : "window";
      this.groups = updated;
    } else {
      const { groups, global } = parseGroups(this.md, src, true);
      this.path = "full";
      this.groups = groups;
      this.windowed = !global && groups.every((group) => group.lines !== undefined);
    }
    this.lines = lines;
    return mergeBlocks(this.groups);
  }

  private window(lines: string[]): Group[] | undefined {
    const old = this.lines;
    const groups = this.groups;
    let a = 0;
    while (a < old.length && a < lines.length && old[a] === lines[a]) a += 1;
    if (a === old.length && a === lines.length) return groups;
    let tail = 0;
    while (tail < old.length - a && tail < lines.length - a && old[old.length - 1 - tail] === lines[lines.length - 1 - tail]) tail += 1;
    const b = old.length - tail;
    const shift = lines.length - old.length;
    if (groups.length === 0) return undefined;

    let first = 0;
    let last = groups.length - 1;
    for (const [index, group] of groups.entries()) if ((group.lines?.[0] ?? Infinity) <= a) first = index;
    for (let index = groups.length - 1; index >= 0; index -= 1) if ((groups[index]?.lines?.[1] ?? -1) >= b) last = index;
    if (first > last) [first, last] = [last, first];
    const before = groups[first - 1];
    const after = groups[last + 1];
    const start = before?.lines?.[0] ?? 0;
    const end = (after?.lines?.[1] ?? old.length) + shift;
    const text = lines.slice(start, end).join("\n") + (end < lines.length ? "\n" : "");

    const { groups: parsed, global } = parseGroups(this.md, text, true);
    if (global) return undefined;
    const fresh: Group[] = [];
    for (const group of parsed) {
      if (!group.lines) return undefined;
      fresh.push({ ...group, lines: [group.lines[0] + start, group.lines[1] + start] });
    }
    if (before && !sameGroup(before, fresh[0], 0)) return undefined;
    if (after && !sameGroup(after, fresh.at(-1), shift)) return undefined;
    const middle = fresh.slice(before ? 1 : 0, after ? fresh.length - 1 : fresh.length);
    if (before && after && fresh.length < 2) return undefined;
    if (middle.some((group) => group.heading) || groups.slice(first, last + 1).some((group) => group.heading)) return undefined;

    const moved = groups.slice(last + 1).map((group): Group => (group.lines ? { ...group, lines: [group.lines[0] + shift, group.lines[1] + shift] } : group));
    return [...groups.slice(0, first), ...middle, ...moved];
  }
}

/** Idiomorph removes a node only when this says so, and an HTML block's frame is not the markdown's to remove. */
function keepsFrame(node: Node): boolean {
  return !(node instanceof HTMLIFrameElement && node.classList.contains("html-frame"));
}

const blockKeys = new WeakMap<Comment, string>();
const blockLines = new WeakMap<Comment, number>();

/** Whether `node` is the comment that starts a preview block. */
export function isBlockMark(node: Node): boolean {
  return node.nodeType === Node.COMMENT_NODE && blockKeys.has(node as Comment);
}

/** The 0-based source line of the block that `mark` starts, if it has one. */
export function blockLine(mark: Node): number | undefined {
  return mark.nodeType === Node.COMMENT_NODE ? blockLines.get(mark as Comment) : undefined;
}

function markBlock(mark: Comment, { html, line }: Block): void {
  blockKeys.set(mark, html);
  if (line === undefined) blockLines.delete(mark);
  else blockLines.set(mark, line);
}

interface Shown {
  mark: Comment;
  key: string;
  nodes: ChildNode[];
  index: number;
  used: boolean;
}

/** The one element in `nodes`, when every other node is whitespace text equal to its counterpart in `like`. */
function soleElement(nodes: readonly Node[], like: readonly Node[]): Element | undefined {
  if (nodes.length !== like.length) return undefined;
  let element: Element | undefined;
  for (const [index, node] of nodes.entries()) {
    const other = like[index];
    if (node instanceof Element && other instanceof Element && node.tagName === other.tagName && element === undefined) element = node;
    else if (node.nodeType !== Node.TEXT_NODE || other?.nodeType !== Node.TEXT_NODE || node.textContent !== other.textContent) return undefined;
  }
  return element;
}

/**
 * Makes `root` show `blocks`. A block whose HTML `root` already shows keeps its nodes, including
 * whatever the post-render passes put there. A changed block is morphed into the old block at its
 * place when both are one element with the same tag, and built fresh by `build` otherwise. Each
 * block starts at an empty comment, which selectors and layout ignore and which holds the
 * block's source line for `blockLine`.
 */
export function reconcile(root: Element, blocks: readonly Block[], build: (html: string) => Node[]): void {
  const shown: Shown[] = [];
  for (const node of [...root.childNodes]) {
    const key = node.nodeType === Node.COMMENT_NODE ? blockKeys.get(node as Comment) : undefined;
    const last = shown.at(-1);
    if (key !== undefined) shown.push({ mark: node as Comment, key, nodes: [], index: shown.length, used: false });
    else if (last) last.nodes.push(node);
    else node.remove();
  }
  const byKey = new Map<string, Shown[]>();
  for (const block of shown) {
    const same = byKey.get(block.key);
    if (same) same.push(block);
    else byKey.set(block.key, [block]);
  }
  const kept = blocks.map(({ html }) => {
    const block = byKey.get(html)?.shift();
    if (block) block.used = true;
    return block;
  });

  const sequence: Node[] = [];
  let cursor = 0;
  for (const [index, block] of blocks.entries()) {
    const keep = kept[index];
    if (keep) {
      cursor = keep.index + 1;
      markBlock(keep.mark, block);
      sequence.push(keep.mark, ...keep.nodes);
      continue;
    }
    const fresh = build(block.html);
    const old = shown[cursor];
    const element = old && !old.used ? soleElement(old.nodes, fresh) : undefined;
    const replacement = fresh.find((node) => node instanceof Element);
    if (old && element && replacement) {
      old.used = true;
      cursor += 1;
      markBlock(old.mark, block);
      // An HTML block's frame stays through the morph, so an edit draws it again behind the one shown (M38.2).
      const morphed = Idiomorph.morph(element, replacement, { morphStyle: "outerHTML", callbacks: { beforeNodeRemoved: keepsFrame } });
      if (!Array.isArray(morphed)) throw new Error("idiomorph deferred a morph without head handling");
      // A frame kept through the morph goes when its place is no longer an HTML block, such as one turned into a callout (M38.F1).
      for (const node of morphed) {
        if (!(node instanceof Element)) continue;
        for (const frame of node.querySelectorAll("iframe.html-frame")) if (!frame.parentElement?.matches(".html-block[data-html]")) frame.remove();
      }
      sequence.push(old.mark, ...old.nodes.flatMap((node) => (node === element ? morphed : [node])));
      continue;
    }
    const mark = document.createComment("");
    markBlock(mark, block);
    sequence.push(mark, ...fresh);
  }

  for (const block of shown) {
    if (block.used) continue;
    block.mark.remove();
    for (const node of block.nodes) node.remove();
  }
  let at = root.firstChild;
  for (const node of sequence) {
    if (node === at) at = at.nextSibling;
    else root.insertBefore(node, at);
  }
}
