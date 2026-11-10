/**
 * Cells copied from a spreadsheet as tab-separated text, as a GFM pipe table whose first row is its
 * heading, or null when the text is not cells (M15.6): at least two rows, each with the same number
 * of tabs, one or more. Rows that all start with a tab are code indented with tabs, not cells.
 */
export function tsvTable(text: string): string | null {
  const rows = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  if (rows.length < 2 || rows.every((row) => row.startsWith("\t"))) return null;
  const width = rows[0]?.split("\t").length ?? 0;
  if (width < 2 || rows.some((row) => row.split("\t").length !== width)) return null;
  // A backslash before a pipe is escaped first, so the pipe's own escape stays one.
  const cellOf = (cell: string) => cell.trim().replace(/\\(?=\|)/g, "\\\\").replace(/\|/g, "\\|");
  const line = (row: string) => `| ${row.split("\t").map(cellOf).join(" | ")} |`;
  const [heading = "", ...body] = rows;
  return [line(heading), `| ${Array(width).fill("---").join(" | ")} |`, ...body.map(line)].join("\n");
}
