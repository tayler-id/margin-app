/** How a column's cells sit, as its part of the line of dashes says. */
export type Align = "none" | "left" | "center" | "right";

/** A row as Margin writes one: a pipe at each edge and a space each side of a cell. An empty cell is two spaces. */
export function printRow(cells: readonly string[]): string {
  return `| ${cells.join(" | ")} |`;
}

export function alignOf(dashes: string): Align {
  const cell = dashes.trim();
  if (!/^:?-+:?$/.test(cell)) return "none";
  const [left, right] = [cell.startsWith(":"), cell.endsWith(":")];
  return left && right ? "center" : left ? "left" : right ? "right" : "none";
}

const dashes: Readonly<Record<Align, string>> = { none: "---", left: ":---", center: ":---:", right: "---:" };

export function printDashes(align: readonly Align[]): string {
  return printRow(align.map((each) => dashes[each]));
}

/** A row's cells filled out to the table's width, so the same column is at the same place in every row. */
export function columnsOf(cells: readonly string[], count: number): string[] {
  return [...cells, ...Array<string>(Math.max(0, count - cells.length)).fill("")];
}

/** One change to a table's columns: a new empty one at a place, one taken out, one copied beside itself, or one moved. */
export type ColumnChange = { insert: number } | { remove: number } | { copy: number } | { move: number; to: number };

/** `row` after the change, with `blank` in a new column. The line of dashes is a row of this kind too. */
export function changeColumn<T>(row: readonly T[], change: ColumnChange, blank: T): T[] {
  if ("insert" in change) return [...row.slice(0, change.insert), blank, ...row.slice(change.insert)];
  if ("remove" in change) return row.filter((_, at) => at !== change.remove);
  if ("copy" in change) return [...row.slice(0, change.copy + 1), row[change.copy] ?? blank, ...row.slice(change.copy + 1)];
  const rest = row.filter((_, at) => at !== change.move);
  return [...rest.slice(0, change.to), row[change.move] ?? blank, ...rest.slice(change.to)];
}

/** Every row of cells after the same change. */
export function withColumn(grid: readonly (readonly string[])[], change: ColumnChange): string[][] {
  return grid.map((row) => changeColumn(row, change, ""));
}

/** A cell that is a number, with a currency sign, thousands commas or a percent sign set aside. */
function numberOf(text: string): number | null {
  const bare = text
    .trim()
    .replace(/^(-?)[$€£¥]/, "$1")
    .replace(/,/g, "")
    .replace(/%$/, "");
  return /^-?\d+(?:\.\d+)?$/.test(bare) ? Number(bare) : null;
}

/**
 * The order that sorts a column's cells, as indexes into them. Numbers come first by value, then
 * text by its letters with digits read as numbers, so "item 9" is before "item 10". Descending
 * turns both around. Empty cells stay last either way, and cells that compare equal keep their order.
 */
export function sortedOrder(cells: readonly string[], descending: boolean): number[] {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const keys = cells.map((cell) => ({ text: cell.trim(), number: numberOf(cell) }));
  const compare = (one: number, other: number): number => {
    const [a, b] = [keys[one], keys[other]];
    if (!a || !b || (a.text === "" && b.text === "")) return 0;
    if (a.text === "" || b.text === "") return a.text === "" ? 1 : -1;
    const ranked = a.number !== null && b.number !== null ? a.number - b.number : a.number !== null ? -1 : b.number !== null ? 1 : collator.compare(a.text, b.text);
    return descending ? -ranked : ranked;
  };
  return cells.map((_, at) => at).sort(compare);
}
