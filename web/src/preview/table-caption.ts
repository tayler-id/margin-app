/** M24.59: a numbered table's caption moved from its figure into the table as the table's own `caption`, which WCAG 2.2's H39 names. */
export function tableCaptions(root: ParentNode): void {
  for (const figcaption of root.querySelectorAll("figure.table > figcaption")) {
    const table = [...(figcaption.parentElement?.children ?? [])].find((child) => child.tagName === "TABLE");
    if (!table) continue;
    const caption = document.createElement("caption");
    caption.append(...figcaption.childNodes);
    table.prepend(caption);
    figcaption.remove();
  }
}
