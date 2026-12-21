// M24.592: the export document as a block list, which native lays out and tags as a PDF (M24.593 to M24.596).

export interface TaggedRun {
  text: string;
  bold?: true;
  italic?: true;
  code?: true;
  strike?: true;
  link?: string;
  lang?: string;
}

/** What the page computed for a block, with the template's CSS applied. Sizes are in CSS pixels. */
export interface BlockStyle {
  font: string;
  size: number;
  weight: number;
  italic: boolean;
  color: string;
  lineHeight: number;
  before: number;
  after: number;
  align: "left" | "center" | "right" | "justify";
}

export interface TaggedCell {
  header: boolean;
  runs: TaggedRun[];
}

export type TaggedBlock =
  | { role: "H1" | "H2" | "H3" | "H4" | "H5" | "H6" | "P"; runs: TaggedRun[]; style: BlockStyle; lang?: string }
  | { role: "Code"; text: string; language?: string; style: BlockStyle }
  | { role: "BlockQuote"; blocks: TaggedBlock[]; style: BlockStyle }
  | { role: "L"; ordered: boolean; items: { label: string; blocks: TaggedBlock[] }[]; style: BlockStyle }
  | { role: "Table"; caption?: TaggedRun[]; rows: TaggedCell[][]; style: BlockStyle }
  | { role: "Figure"; src: string; alt: string; caption?: TaggedRun[]; style: BlockStyle }
  | { role: "Formula"; alt: string; style: BlockStyle }
  | { role: "Rule" };

export interface TaggedDocument {
  title: string;
  lang: string;
  blocks: TaggedBlock[];
}

type Marks = Omit<TaggedRun, "text">;

const same = (a: Marks, b: Marks) => a.bold === b.bold && a.italic === b.italic && a.code === b.code && a.strike === b.strike && a.link === b.link && a.lang === b.lang;

/** Adds text with its marks, joined to the last run when the marks are the same. */
function push(text: string, marks: Marks, into: TaggedRun[]): void {
  if (text === "") return;
  const last = into.at(-1);
  if (last && same(last, marks)) last.text += text;
  else into.push({ text, ...marks });
}

/** A node's text as runs, each with the marks around it, next runs with the same marks joined. Math reads as its TeX source. */
function runs(node: Node, marks: Marks = {}, into: TaggedRun[] = []): TaggedRun[] {
  return runsOf(node.childNodes, marks, into);
}

/** The same for nodes that sit side by side, such as an item's words before the list inside it. */
function runsOf(nodes: Iterable<Node>, marks: Marks = {}, into: TaggedRun[] = []): TaggedRun[] {
  for (const child of nodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      push(child.textContent ?? "", marks, into);
      continue;
    }
    if (!(child instanceof Element)) continue;
    const tag = child.tagName.toLowerCase();
    if (tag === "input") continue;
    if (tag === "br") {
      push("\n", marks, into);
      continue;
    }
    if (tag === "math") {
      push(child.querySelector('annotation[encoding="application/x-tex"]')?.textContent ?? child.textContent ?? "", marks, into);
      continue;
    }
    const next: Marks = { ...marks };
    if (tag === "strong" || tag === "b") next.bold = true;
    if (tag === "em" || tag === "i") next.italic = true;
    if (tag === "code" || tag === "kbd" || tag === "samp") next.code = true;
    if (tag === "del" || tag === "s") next.strike = true;
    const href = tag === "a" ? child.getAttribute("href") : null;
    if (href) next.link = href;
    const lang = child.getAttribute("lang");
    if (lang) next.lang = lang;
    if (child.classList.contains("katex-html") || child.getAttribute("aria-hidden") === "true") continue;
    runs(child, next, into);
  }
  return into;
}

/** Runs with the whitespace a block's edges carry taken off, as the page would not draw it. */
function trimmed(list: TaggedRun[]): TaggedRun[] {
  const first = list[0];
  if (first) first.text = first.text.replace(/^\s+/, "");
  const last = list.at(-1);
  if (last) last.text = last.text.replace(/\s+$/, "");
  return list.filter((run) => run.text !== "");
}

const blockTags = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "table", "figure", "pre", "blockquote", "hr", "div", "section", "details", "aside", "dl"]);
const hasBlocks = (element: Element) => [...element.children].some((child) => blockTags.has(child.tagName.toLowerCase()));
// Elements that are running text. Any other child of a container, such as a summary or a term, is a block of its own.
const inlineTags = new Set(["a", "abbr", "b", "bdi", "bdo", "br", "cite", "code", "data", "del", "dfn", "em", "i", "img", "input", "ins", "kbd", "label", "mark", "math", "q", "s", "samp", "small", "span", "strong", "sub", "sup", "time", "u", "var", "wbr"]);

/**
 * A container's blocks in order. Words and running text written straight into it, beside its
 * blocks or alone, are paragraphs in the container's own style, so an item that is words and then
 * a list keeps its words (M24.597).
 */
function inside(element: Element, styleOf: (element: Element) => BlockStyle): TaggedBlock[] {
  const found: TaggedBlock[] = [];
  let words: Node[] = [];
  const paragraph = () => {
    const list = trimmed(runsOf(words));
    if (list.length > 0) found.push({ role: "P", runs: list, style: styleOf(element) });
    words = [];
  };
  for (const child of element.childNodes) {
    if (child instanceof Element && !inlineTags.has(child.tagName.toLowerCase())) {
      paragraph();
      found.push(...block(child, styleOf));
    } else words.push(child);
  }
  paragraph();
  return found;
}

/**
 * The export article's blocks, in order, each with the style `styleOf` gives its element. A container
 * a block cannot name, such as a callout's div, is read through to the blocks inside it.
 */
export function taggedBlocks(article: Element, styleOf: (element: Element) => BlockStyle): TaggedBlock[] {
  return [...article.children].flatMap((child) => block(child, styleOf));
}

function block(element: Element, styleOf: (element: Element) => BlockStyle): TaggedBlock[] {
  const tag = element.tagName.toLowerCase();
  const style = () => styleOf(element);
  if (/^h[1-6]$/.test(tag)) return [{ role: tag.toUpperCase() as "H1", runs: trimmed(runs(element)), style: style() }];
  if (tag === "p") {
    const image = element.querySelector(":scope > img");
    if (image && (element.textContent ?? "").trim() === "") return [{ role: "Figure", src: image.getAttribute("src") ?? "", alt: image.getAttribute("alt") ?? "", style: style() }];
    const list = trimmed(runs(element));
    return list.length === 0 ? [] : [{ role: "P", runs: list, style: style() }];
  }
  if (tag === "hr") return [{ role: "Rule" }];
  if (tag === "pre") {
    const code = element.querySelector("code");
    const language = [...(code?.classList ?? [])].find((name) => name.startsWith("language-"))?.slice("language-".length);
    return [{ role: "Code", text: (element.textContent ?? "").replace(/\n$/, ""), ...(language ? { language } : {}), style: style() }];
  }
  if (tag === "blockquote") return [{ role: "BlockQuote", blocks: inside(element, styleOf), style: style() }];
  if (tag === "ul" || tag === "ol") {
    const ordered = tag === "ol";
    let number = Number(element.getAttribute("start") ?? "1");
    const items = [...element.children]
      .filter((child) => child.tagName.toLowerCase() === "li")
      .map((item) => {
        const box = item.querySelector(":scope > input[type=checkbox], :scope > p > input[type=checkbox]") as HTMLInputElement | null;
        const label = box ? (box.checked || box.hasAttribute("checked") ? "☑" : "☐") : ordered ? `${number}.` : "•";
        number += 1;
        const inner = hasBlocks(item) ? inside(item, styleOf) : [{ role: "P" as const, runs: trimmed(runs(item)), style: styleOf(item) }];
        return { label, blocks: inner };
      });
    return [{ role: "L", ordered, items, style: style() }];
  }
  if (tag === "table") {
    const caption = element.querySelector(":scope > caption");
    const rows = [...element.querySelectorAll(":scope > thead > tr, :scope > tbody > tr, :scope > tr, :scope > tfoot > tr")].map((row) =>
      [...row.children].filter((cell) => cell.tagName === "TH" || cell.tagName === "TD").map((cell) => ({ header: cell.tagName === "TH", runs: trimmed(runs(cell)) })),
    );
    return [{ role: "Table", ...(caption ? { caption: trimmed(runs(caption)) } : {}), rows, style: style() }];
  }
  if (tag === "figure") {
    const image = element.querySelector("img");
    const caption = element.querySelector(":scope > figcaption");
    if (image) return [{ role: "Figure", src: image.getAttribute("src") ?? "", alt: image.getAttribute("alt") ?? "", ...(caption ? { caption: trimmed(runs(caption)) } : {}), style: style() }];
  }
  const math = element.querySelector(':scope > math, :scope > .katex-display math, :scope > .katex math');
  if (math) {
    // KaTeX writes the math twice, as MathML and as a drawing a screen reader skips, and the runs read the MathML alone.
    const source = math.querySelector('annotation[encoding="application/x-tex"]')?.textContent ?? math.textContent ?? "";
    const all = trimmed(runs(element));
    const only = all[0];
    if (all.length === 1 && only && Object.keys(only).length === 1 && only.text === source.trim()) return [{ role: "Formula", alt: source, style: style() }];
  }
  if (hasBlocks(element)) return inside(element, styleOf);
  const list = trimmed(runs(element));
  return list.length === 0 ? [] : [{ role: "P", runs: list, style: style() }];
}
