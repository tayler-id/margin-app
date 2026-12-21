/** A table cell with more characters than this wraps. One with this many or fewer stays on one line (M24.41). */
export const shortCell = 24;

/** Marks each table cell longer than `shortCell` as long, so the preview's styles let it wrap. */
export function markLongCells(root: ParentNode): void {
  for (const cell of root.querySelectorAll("th, td")) {
    if ((cell.textContent ?? "").trim().length > shortCell) cell.classList.add("long");
  }
}
