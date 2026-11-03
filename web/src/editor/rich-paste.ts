import { EditorView } from "@codemirror/view";
import TurndownService from "turndown";
import { highlightedCodeBlock, taskListItems } from "turndown-plugin-gfm";
import { inCode } from "./paste";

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

function fenceFor(code: string): string {
  const longest = Math.max(0, ...[...code.matchAll(/^`{3,}/gm)].map((match) => match[0].length));
  return "`".repeat(Math.max(3, longest + 1));
}

function converter(): TurndownService {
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
  service.addRule("bareCodeBlock", {
    filter: (node) => node.nodeName === "PRE" && node.firstElementChild?.nodeName !== "CODE",
    replacement: (_content, node) => {
      const code = (node.textContent ?? "").replace(/\n$/, "");
      const fence = fenceFor(code);
      return `\n\n${fence}\n${code}\n${fence}\n\n`;
    },
  });
  service.addRule("tableCell", {
    filter: ["th", "td"],
    replacement: (content, node) => `${cellPrefix(node)}${content.replace(/\\?\n+/g, " ").replace(/\|/g, "\\|").trim()} |`,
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
  return service;
}

let shared: TurndownService | undefined;

/**
 * Markdown for HTML from the clipboard, or null when plain text says it better: HTML with no
 * element Markdown can show, or a code editor's copy, whose indents conversion would collapse.
 * DOMParser builds an inert document, so nothing in the HTML runs or loads.
 */
export function htmlToMarkdown(html: string): string | null {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  for (const node of body.querySelectorAll("br.Apple-interchange-newline")) node.remove();
  // WebKit hands a paste over with every space as a non-breaking one. Plain spaces keep the
  // note free of invisible characters and let turndown move spaces outside emphasis.
  const text = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let node = text.nextNode(); node; node = text.nextNode()) node.nodeValue = (node.nodeValue ?? "").replaceAll("\u00a0", " ");
  if (codeEditorCopy(body)) return null;
  const elements = [...body.querySelectorAll("*")];
  const meaningful = elements.some((node) => (node.matches(markup) && !docsWrapper(node)) || styledSpan(node)) || body.querySelectorAll("p").length > 1;
  if (!meaningful) return null;
  shared ??= converter();
  return shared.turndown(body);
}

/**
 * ⌘V with HTML on the clipboard inserts Markdown converted from it. A paste into code or a link,
 * a paste with an image (the image paste takes it), and HTML that plain text says better go
 * through as plain text. ⌥⇧⌘V reaches here with plain text only.
 */
export const richPaste = EditorView.domEventHandlers({
  paste(event, view) {
    const { state } = view;
    const html = event.clipboardData?.getData("text/html");
    if (!html || state.readOnly) return false;
    if (state.selection.ranges.some((range) => inCode(state, range.from, 1) || inCode(state, range.to, -1))) return false;
    const markdown = htmlToMarkdown(html);
    if (markdown === null || markdown.trim() === "") return false;
    view.dispatch(state.replaceSelection(markdown), { scrollIntoView: true, userEvent: "input.paste" });
    return true;
  },
});
