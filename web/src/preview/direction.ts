/** The blocks that hold running text, and the lists, quotes and tables around them (M24.35). */
const blocks = "h1, h2, h3, h4, h5, h6, p, ul, ol, blockquote, table, dl";
/** Parts that follow the list or table they sit in, so its markers stay on one side and a column stays aligned. */
const parts = "li, th, td, caption, dt, dd";

/** Scripts written right to left, whose letters are strong right-to-left characters. */
const rightToLeft = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}\p{Script=Hanifi_Rohingya}]/u;

/** The direction of `text`'s first letter, or undefined when it holds none, as for digits alone. */
export function directionOf(text: string): "rtl" | "ltr" | undefined {
  const letter = /\p{L}/u.exec(text)?.[0];
  if (letter === undefined) return undefined;
  return rightToLeft.test(letter) ? "rtl" : "ltr";
}

/**
 * Gives each heading, paragraph, list, quote and table under `root` the direction of its own first
 * letter where that differs from the direction around it, so a Hebrew paragraph runs right to left
 * beside an English one and a Hebrew list puts its markers on the right, while a note written left
 * to right is as it was. An item, a cell and whatever sits in one follow their list or table, so an
 * English item in a Hebrew list keeps the list's side. The direction is written out because
 * `dir="auto"` on a list skips every child that carries its own. Code, rules and pictures keep the
 * page's direction, and a block that names its own keeps it. This runs on the DOM after rendering,
 * so the HTML that markdown-it writes, which the spec examples compare, is as it was.
 */
export function markDirections(root: ParentNode, around: "ltr" | "rtl" = "ltr"): void {
  for (const element of root.querySelectorAll(blocks)) {
    if (element.hasAttribute("dir") || element.parentElement?.closest(parts)) continue;
    const direction = directionOf(element.textContent ?? "");
    const inherited = element.parentElement?.closest("[dir]")?.getAttribute("dir") ?? around;
    if (direction && direction !== inherited) element.setAttribute("dir", direction);
  }
}
