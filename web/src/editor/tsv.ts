import { tableOf } from "../tables/csv";

/**
 * Cells copied from a spreadsheet as tab-separated text, as a GFM pipe table whose first row is its
 * heading, or null when the text is not cells (M15.6): at least two rows, each with the same number
 * of tabs, one or more. Rows that all start with a tab are code indented with tabs, not cells. A
 * paste has to pass that test, since it was not asked to make a table. The table is written as
 * Convert CSV or TSV to Table writes one (M19.3).
 */
export function tsvTable(text: string): string | null {
  const rows = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  if (rows.length < 2 || rows.every((row) => row.startsWith("\t"))) return null;
  const cells = rows.map((row) => row.split("\t"));
  const width = cells[0]?.length ?? 0;
  if (width < 2 || cells.some((row) => row.length !== width)) return null;
  return tableOf(cells);
}
