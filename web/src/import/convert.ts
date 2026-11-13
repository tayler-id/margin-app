import { htmlToMarkdown } from "../editor/rich-paste";

/** One thing an import could not carry into Markdown, as native's `ImportLoss` has it (M24.10). */
export interface ImportLoss {
  kind: "color" | "highlight" | "underline" | "raised" | "alignment" | "mergedCells" | "embedded" | "images";
  places: number;
}

/** The reply to native's convertDocument. */
export interface ConvertedDocument {
  markdown: string;
  losses: ImportLoss[];
}

/** How native marks an image it kept: the rest is the image's number. Any other image is only pointed at. */
const kept = "margin-import:";

const style = (node: Element): string => node.getAttribute("style") ?? "";
const all = (body: HTMLElement, selector: string, counts: (node: Element) => boolean = () => true): number => [...body.querySelectorAll(selector)].filter(counts).length;

/**
 * What the converter passes over, by kind and in native's order. The text of each stays in the note.
 * Only what an element says of itself is read, so a color a style sheet gives is not counted.
 */
const counters: readonly [ImportLoss["kind"], (body: HTMLElement) => number][] = [
  ["color", (body) => all(body, "font[color], [style]", (node) => node.matches("font[color]") || /(^|;)\s*color\s*:/i.test(style(node)))],
  ["highlight", (body) => all(body, "mark, [style]", (node) => node.matches("mark") || /(^|;)\s*background(-color)?\s*:/i.test(style(node)))],
  // A link is underlined by what it is.
  ["underline", (body) => all(body, "u, [style]", (node) => !node.closest("a") && (node.matches("u") || /text-decoration[^;]*\bunderline\b/i.test(style(node))))],
  ["raised", (body) => all(body, "sup, sub")],
  // A cell's alignment is kept, in the table's rule line.
  ["alignment", (body) => all(body, "[align], [style]", (node) => !node.matches("table, tr, td, th, col, img") && /^(center|right|justify)$/i.test(node.getAttribute("align") ?? /text-align\s*:\s*(\w+)/i.exec(style(node))?.[1] ?? ""))],
  ["mergedCells", (body) => all(body, "td, th", (cell) => Number(cell.getAttribute("colspan") ?? "1") > 1 || Number(cell.getAttribute("rowspan") ?? "1") > 1)],
  ["embedded", (body) => all(body, "iframe, video, audio, object, embed, form, canvas, svg, math")],
  ["images", (body) => all(body, "img", (image) => !(image.getAttribute("src") ?? "").startsWith(kept))],
];

/**
 * Markdown for a document's HTML, by the converter rich paste uses, and a count of what it could not
 * hold. HTML with no markup Markdown can show gives its words. DOMParser builds an inert document, so
 * nothing in the HTML runs or loads.
 */
export function convertDocument(html: string): ConvertedDocument {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  const losses = counters.map(([kind, count]) => ({ kind, places: count(body) })).filter(({ places }) => places > 0);
  for (const node of body.querySelectorAll("script, style, noscript")) node.remove();
  return { markdown: (htmlToMarkdown(html) ?? body.textContent ?? "").trim(), losses };
}
