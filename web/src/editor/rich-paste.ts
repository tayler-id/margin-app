import { EditorView } from "@codemirror/view";
import TurndownService from "turndown";
import { highlightedCodeBlock, taskListItems } from "turndown-plugin-gfm";
import { inCode } from "./paste";
import { listPaste } from "./list-paste";
import { insertPaste } from "./paste-menu";
import { tsvTable } from "./tsv";

/** Elements whose meaning Markdown can carry. HTML with none of them pastes as its plain text. */
const markup = "h1,h2,h3,h4,h5,h6,ul,ol,table,blockquote,pre,hr,img,a[href],strong,b,em,i,del,s,strike,code";

const style = (node: Element) => node.getAttribute("style") ?? "";
const bold = (node: Element) => /font-weight\s*:\s*(bold|bolder|[6-9]00)\b/i.test(style(node));
const italic = (node: Element) => /font-style\s*:\s*italic\b/i.test(style(node));
const struck = (node: Element) => /text-decoration[^;]*\bline-through\b/i.test(style(node));
const styledSpan = (node: Element) => node.nodeName === "SPAN" && (bold(node) || italic(node) || struck(node));

/** Google Docs wraps a whole copy in a `<b>` whose style turns bold off. */
const docsWrapper = (node: Element) => node.nodeName === "B" && node.id.startsWith("docs-internal-guid");

/** A code editor's copy sets `white-space: pre` and colors spans. Converting it would collapse its indents. */
const codeEditorCopy = (body: HTMLElement) => [...body.querySelectorAll("[style]")].some((node) => /white-space\s*:\s*pre\s*(;|$)/i.test(style(node)));

function alignment(cell: Element): string {
  const align = (cell.getAttribute("align") ?? /text-align\s*:\s*(\w+)/i.exec(style(cell))?.[1] ?? "").toLowerCase();
  return align === "left" ? ":--" : align === "right" ? "--:" : align === "center" ? ":-:" : "---";
}

const cellPrefix = (cell: Element) => (cell.parentElement?.firstElementChild === cell ? "| " : " ");

/** Clean Markdown keeps a paste's structure and drops its styling (M15.5). */
export type PasteStyle = "keep" | "clean";

function converter(style: PasteStyle): TurndownService {
  const service = new TurndownService({
    headingStyle: "atx",
    hr: "---",
    bulletListMarker: "-",
    codeBlockStyle: "fenced",
    fence: "```",
    emDelimiter: "*",
    strongDelimiter: "**",
    br: "\\",
  });
  service.use([highlightedCodeBlock, taskListItems]);
  service.remove(["script", "style", "noscript", "caption"]);
  service.addRule("docsWrapper", { filter: (node) => docsWrapper(node), replacement: (content) => content });
  service.addRule("strikethrough", { filter: ["del", "s", "strike"], replacement: (content) => (content.trim() ? `~~${content}~~` : "") });
  service.addRule("styledSpan", {
    filter: (node) => styledSpan(node),
    replacement: (content, node) => {
      if (!content.trim()) return content;
      let text = content;
      if (struck(node)) text = `~~${text}~~`;
      if (italic(node)) text = `*${text}*`;
      if (bold(node)) text = `**${text}**`;
      return text;
    },
  });
  service.addRule("listItem", {
    filter: "li",
    replacement: (content, node) => {
      const parent = node.parentElement;
      const start = Number(parent?.getAttribute("start") ?? "1");
      const prefix = parent?.nodeName === "OL" ? `${start + [...parent.children].indexOf(node)}. ` : "- ";
      const text = content.replace(/^\n+/, "").replace(/\n+$/, "").replace(/^(\[[ x]\])\s+/, "$1 ");
      return prefix + text.replace(/\n/g, `\n${" ".repeat(prefix.length)}`) + (node.nextElementSibling ? "\n" : "");
    },
  });
  service.addRule("tableCell", {
    filter: ["th", "td"],
    // A row is one line, so a cell's line breaks, paragraphs and list items become <br>, as Convert to Table writes a CSV field's (M24.42).
    replacement: (content, node) => `${cellPrefix(node)}${content.replace(/\\?\n+/g, "\n").trim().replace(/\n/g, "<br>").replace(/\|/g, "\\|")} |`,
  });
  service.addRule("tableRow", {
    filter: "tr",
    replacement: (content, node) => {
      const heading = node.closest("table")?.rows[0] === node;
      const rule = heading ? `\n${[...node.children].map((cell) => `${cellPrefix(cell)}${alignment(cell)} |`).join("")}` : "";
      return `\n${content}${rule}`;
    },
  });
  service.addRule("tableSection", { filter: ["thead", "tbody", "tfoot"], replacement: (content) => content });
  service.addRule("table", {
    filter: "table",
    replacement: (content, node) => {
      const caption = node.querySelector(":scope > caption")?.textContent?.trim();
      const table = content.replace(/\n+/g, "\n").trim();
      return `\n\n${caption ? `${caption}\n\n` : ""}${table}\n\n`;
    },
  });
  if (style === "clean") {
    // Added last, so these come before the rules above.
    service.addRule("cleanInline", { filter: (node) => node.matches("strong, b, em, i, del, s, strike") || styledSpan(node), replacement: (content) => content });
    service.addRule("cleanImage", { filter: "img", replacement: (_content, node) => node.getAttribute("alt") ?? "" });
  }
  return service;
}

const shared: Partial<Record<PasteStyle, TurndownService>> = {};

let literal: TurndownService | undefined;

/**
 * Text a page set in plain paragraphs, as written (M24.44): nothing escaped, and each line break a
 * line end, so Markdown copied as text stays Markdown. The paragraphs stay apart.
 */
function literalText(body: HTMLElement): string {
  if (!literal) {
    literal = new TurndownService({ br: "" });
    literal.escape = (text: string) => text;
    literal.remove(["script", "style", "noscript"]);
    literal.addRule("docsWrapper", { filter: (node) => docsWrapper(node), replacement: (content) => content });
  }
  return literal.turndown(body);
}

/**
 * Markdown for HTML from the clipboard, or null when plain text says it better: HTML with no
 * element Markdown can show, or a code editor's copy, whose indents conversion would collapse.
 * DOMParser builds an inert document, so nothing in the HTML runs or loads.
 */
export function htmlToMarkdown(html: string, style: PasteStyle = "keep"): string | null {
  const body = parsed(html);
  // A copied slide or email body can hold megabytes of image data in a src. Its description stays.
  for (const image of body.querySelectorAll('img[src^="data:"]')) image.replaceWith(image.getAttribute("alt") ?? "");
  if (codeEditorCopy(body)) return null;
  const elements = [...body.querySelectorAll("*")];
  const formatted = elements.some((node) => (node.matches(markup) && !docsWrapper(node)) || styledSpan(node));
  // Paragraphs alone keep their breaks through the converter, and their text as written.
  if (!formatted) return body.querySelectorAll("p").length > 1 ? literalText(body) : null;
  return turned(body, style);
}

/**
 * Markdown for a whole document's HTML, whatever it holds (M24.10). A paste has plain text to fall
 * back on, which keeps its lines apart. An imported document has only its HTML, so it is always
 * converted, and its blocks stay apart.
 */
export function documentToMarkdown(html: string): string {
  const body = parsed(html);
  // A break with nothing after it in its block breaks no line. An empty line in a document is a block that holds only one.
  const last = (node: Node): boolean => {
    for (let next = node.nextSibling; next; next = next.nextSibling) if (next.nodeType !== Node.TEXT_NODE || (next.nodeValue ?? "").trim() !== "") return false;
    return true;
  };
  for (const br of [...body.querySelectorAll("br")]) if (last(br)) br.remove();
  return turned(body, "keep");
}

/** The HTML as an inert document's body, with what WebKit adds to a copy taken out. */
function parsed(html: string): HTMLElement {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  for (const node of body.querySelectorAll("br.Apple-interchange-newline")) node.remove();
  // WebKit hands a paste over with every space as a non-breaking one. Plain spaces keep the
  // note free of invisible characters and let turndown move spaces outside emphasis.
  const text = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let node = text.nextNode(); node; node = text.nextNode()) node.nodeValue = (node.nodeValue ?? "").replaceAll("\u00a0", " ");
  return body;
}

/**
 * Gives each row a cell for every column (M24.42). A merged cell keeps its text in its first column
 * and row, and the cells it covered come back empty, so each value stays in its column.
 */
function splitMerged(table: HTMLTableElement): void {
  const rows = [...table.rows];
  const grid: (HTMLTableCellElement | null)[][] = rows.map(() => []);
  rows.forEach((row, r) => {
    let c = 0;
    for (const cell of [...row.cells]) {
      while (grid[r]?.[c] !== undefined) c += 1;
      const across = Math.max(1, cell.colSpan);
      const down = Math.max(1, cell.rowSpan);
      for (let dr = 0; dr < down && r + dr < rows.length; dr += 1) {
        for (let dc = 0; dc < across; dc += 1) {
          const line = grid[r + dr];
          if (line) line[c + dc] = dr === 0 && dc === 0 ? cell : null;
        }
      }
      c += across;
    }
  });
  const width = Math.max(0, ...grid.map((line) => line.length));
  rows.forEach((row, r) => {
    const tag = r === 0 ? "th" : "td";
    for (let c = 0; c < width; c += 1) row.append(grid[r]?.[c] ?? row.ownerDocument.createElement(tag));
  });
}

/** A header's text without its buttons, when that is one word, such as "python" or "c++". */
function labelOf(header: Element): string | null {
  const copy = header.cloneNode(true) as Element;
  for (const button of copy.querySelectorAll("button")) button.remove();
  const text = (copy.textContent ?? "").trim();
  return /^[A-Za-z][\w+#.-]{0,19}$/.test(text) ? text : null;
}

/**
 * Code blocks as chats and developer tools copy them (M24.45). Each `<pre>` ends up holding one
 * code element, so turndown fences it whole. A header inside the `<pre>` before the code, or just
 * before the `<pre>` in a wrapper of its own, gives its one-word label as the language when the
 * code has no `language-` class, and drops out with its buttons. A header there with a longer title
 * keeps the title and loses its buttons. A `<br>` is a line end. A `<pre>` that holds a table is
 * not code, and gives its table back.
 */
function tidyCodeBlocks(body: HTMLElement): void {
  for (const pre of [...body.querySelectorAll("pre")]) {
    if (pre.querySelector("table")) {
      pre.replaceWith(...pre.childNodes);
      continue;
    }
    for (const br of [...pre.querySelectorAll("br")]) br.replaceWith("\n");
    let label: string | null = null;
    let code = pre.querySelector("code");
    if (code) {
      for (const child of [...pre.children]) if (!child.contains(code)) label ??= labelOf(child);
      pre.replaceChildren(code);
    } else {
      code = pre.ownerDocument.createElement("code");
      code.append(...pre.childNodes);
      pre.append(code);
    }
    const header = pre.previousElementSibling;
    const own = header !== null && (header.querySelector("button") !== null || pre.parentElement?.children.length === 2);
    if (header && own && /^(DIV|SPAN)$/.test(header.nodeName)) {
      const word = labelOf(header);
      if (word) {
        label ??= word;
        header.remove();
      } else {
        for (const button of [...header.querySelectorAll("button")]) button.remove();
      }
    }
    // Turndown reads the first language- class, so a class the code came with stays ahead of this one.
    if (label) code.classList.add(`language-${label.toLowerCase()}`);
  }
}

function turned(body: HTMLElement, style: PasteStyle): string {
  tidyCodeBlocks(body);
  for (const table of body.querySelectorAll("table")) splitMerged(table);
  shared[style] ??= converter(style);
  return shared[style].turndown(body);
}

/** What a pasted table held that a Markdown table cannot (M24.42), as the notice that says so, or null. */
export function tableNotice(html: string): string | null {
  const cells = [...parsed(html).querySelectorAll("th, td")];
  const said: string[] = [];
  if (cells.some((cell) => (cell as HTMLTableCellElement).colSpan > 1 || (cell as HTMLTableCellElement).rowSpan > 1)) said.push("This table needs HTML to keep its merged cells, so Margin split them.");
  if (cells.some((cell) => cell.querySelector("ul, ol, pre, table, blockquote"))) said.push("This table needs HTML to keep the lists, code or tables in its cells, so Margin wrote them as lines.");
  return said.length === 0 ? null : said.join(" ");
}

/** How many pasted images came as data in their src with no file, which a paste leaves out (M7-P3-3), as the notice that says so, or null. */
export function dataImageNotice(html: string): string | null {
  const count = parsed(html).querySelectorAll('img[src^="data:"]').length;
  if (count === 0) return null;
  return `Margin left out ${count} pasted ${count === 1 ? "image that" : "images that"} came as data with no file.`;
}

let notice: (text: string) => void = () => {};

/** Lets rich paste show its notices in the page's toast. */
export function connectRichPaste(host: { notice(text: string): void }): void {
  notice = host.notice;
}

/**
 * ⌘V with HTML on the clipboard inserts Markdown converted from it, and the paste menu offers it
 * as Clean Markdown or plain text until the next edit. Cells copied from a spreadsheet, which come
 * as tab-separated text with no HTML, paste as a pipe table. A paste into code or a link,
 * a paste with an image (the image paste takes it), and HTML that plain text says better go
 * through as plain text. ⌥⇧⌘V reaches here with plain text only, so cells pasted that way become a
 * table too, and the paste menu's Plain Text gives them back.
 */
export const richPaste = EditorView.domEventHandlers({
  paste(event, view) {
    const { state } = view;
    if (state.readOnly) return false;
    if (state.selection.ranges.some((range) => inCode(state, range.from, 1) || inCode(state, range.to, -1))) return false;
    const html = event.clipboardData?.getData("text/html");
    if (!html) {
      // Numbers and Excel cells arrive as tab-separated text with no HTML (M15.6).
      const plain = event.clipboardData?.getData("text/plain") ?? "";
      const found = tsvTable(plain);
      if (found === null) {
        if (listPaste(state, plain) === null) return false;
        insertPaste(view, plain);
        return true;
      }
      // A table needs lines of its own, so text around the caret moves above and below it.
      const { from, to } = state.selection.main;
      const before = state.doc.lineAt(from);
      const after = state.doc.lineAt(to);
      const table = `${state.sliceDoc(before.from, from).trim() === "" ? "" : "\n\n"}${found}${state.sliceDoc(to, after.to).trim() === "" ? "" : "\n\n"}`;
      insertPaste(view, table, { chosen: "keep", texts: { keep: table, clean: table, plain } });
      return true;
    }
    const markdown = htmlToMarkdown(html);
    if (markdown === null || markdown.trim() === "") return false;
    const plain = event.clipboardData?.getData("text/plain") || (new DOMParser().parseFromString(html, "text/html").body.textContent ?? "");
    insertPaste(view, markdown, { chosen: "keep", texts: { keep: markdown, clean: htmlToMarkdown(html, "clean") ?? markdown, plain } });
    const said = [tableNotice(html), dataImageNotice(html)].filter((part) => part !== null).join(" ");
    if (said !== "") notice(said);
    return true;
  },
});
