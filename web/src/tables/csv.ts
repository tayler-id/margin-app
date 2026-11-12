import { columnsOf, printDashes, printRow } from "./model";

/**
 * Plain text as a table's cell (M19.3). A pipe would end the cell and a backtick would start
 * code, so each gets a backslash. A line end becomes `<br>`, since a row is one line, and a
 * `<br>` the text spells out gets a backslash so it stays those four characters. A backslash
 * that stands before a backslash, a pipe, a backtick, a `<` or a line end is doubled, which is
 * what lets `textOf` read the cell back to the same text. The line end is in that list because
 * the `<br>` it becomes starts with a `<`.
 */
export function cellOf(text: string): string {
  return text.replace(/\\(?=[\\|`<\n])|[|`]|<(?=br\s*\/?>)/gi, "\\$&").replace(/\n/g, "<br>");
}

/** A table's cell as plain text: `cellOf` backwards. A `<br>` with no backslash before it is a line end. */
export function textOf(cell: string): string {
  return cell.replace(/\\([\\|`<])|<br\s*\/?>/gi, (_, kept: string | undefined) => kept ?? "\n");
}

/** CSV by RFC 4180: a quoted field keeps its commas and line ends, and `""` inside one is a quote. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at] ?? "";
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[at + 1] === '"') {
        field += '"';
        at += 1;
      } else quoted = false;
    } else if (char === '"' && field === "") {
      quoted = true;
    } else if (char === "," || char === "\n") {
      row.push(field);
      field = "";
      if (char === "\n") {
        rows.push(row);
        row = [];
      }
    } else {
      field += char;
    }
  }
  return [...rows, [...row, field]];
}

/**
 * What reading the text's quotes as CSV finds: a tab outside a quoted field in the first row,
 * which makes the text tab-separated, or the text ending inside a quoted field.
 */
function readQuotes(text: string): { tabbed: boolean; open: boolean } {
  let quoted = false;
  let fieldStart = true;
  let firstRow = true;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (quoted) {
      if (char === '"' && text[at + 1] === '"') at += 1;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === "\t" && firstRow) return { tabbed: true, open: false };
    if (char === "\n") firstRow = false;
    if (char === '"' && fieldStart) quoted = true;
    fieldStart = char === "," || char === "\n";
  }
  return { tabbed: false, open: quoted };
}

/**
 * Whether comma-separated text ends inside a quoted field, so its last field's closing quote is
 * somewhere past it. Reading such text would drop the quote that opened the field.
 */
export function endsInQuotes(text: string): boolean {
  return readQuotes(text).open;
}

/**
 * The rows of comma-separated or tab-separated text. A tab in the first row, outside a quoted
 * field, makes it tab-separated, which has no quoting: every tab ends a cell and every line end a
 * row. Null when the first row has fewer than two cells, which is prose.
 */
export function parseDelimited(text: string): string[][] | null {
  const lines = text.replace(/\r\n?/g, "\n");
  const rows = readQuotes(lines).tabbed ? lines.split("\n").map((line) => line.split("\t")) : parseCsv(lines);
  while (rows.at(-1)?.join("") === "" && (rows.at(-1)?.length ?? 0) === 1) rows.pop();
  return (rows[0]?.length ?? 0) >= 2 ? rows : null;
}

/**
 * CSV with a field quoted only when it holds a comma, a quote, a line end, a tab or a space at
 * either edge. A tab is in that list because a bare one in the first row would make the text
 * read back as tab-separated.
 */
export function printCsv(rows: readonly (readonly string[])[]): string {
  const field = (text: string): string => (/[",\n\t]/.test(text) || text !== text.trim() ? `"${text.replaceAll('"', '""')}"` : text);
  return rows.map((row) => row.map(field).join(",")).join("\n");
}

/**
 * A pipe table whose header is the first row, with every row filled out to the widest. Spaces at
 * a field's edges go, since a table's cell cannot hold them.
 */
export function tableOf(rows: readonly (readonly string[])[]): string {
  const width = Math.max(1, ...rows.map((row) => row.length));
  const print = (row: readonly string[]): string => printRow(columnsOf(row.map((field) => cellOf(field.trim())), width));
  const [header = [], ...body] = rows;
  return [print(header), printDashes(Array<"none">(width).fill("none")), ...body.map(print)].join("\n");
}

/**
 * A row's cells as written, split at each pipe that no backslash escapes. Before the first pipe
 * and after the last there is a cell only when something is written there, as in `a | b`.
 */
function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  for (let at = 0; at < line.length; at += 1) {
    const char = line[at] ?? "";
    if (char === "\\" && at + 1 < line.length) {
      cell += char + (line[at + 1] ?? "");
      at += 1;
    } else if (char === "|") {
      cells.push(cell);
      cell = "";
    } else {
      cell += char;
    }
  }
  const all = [...cells, cell].map((each) => each.trim());
  return all.slice(all[0] === "" ? 1 : 0, all.at(-1) === "" ? -1 : undefined);
}

/**
 * A pipe table's rows as plain text, header first and without its line of dashes, each filled out
 * to the header's width. Null when the text has no line of dashes under its first line.
 */
export function rowsOfTable(table: string): string[][] | null {
  const [header, dashes, ...body] = table.split("\n");
  const marks = dashes === undefined ? [] : splitRow(dashes);
  if (header === undefined || marks.length === 0 || !marks.every((mark) => /^:?-+:?$/.test(mark))) return null;
  const width = splitRow(header).length;
  return [header, ...body].map((line) => columnsOf(splitRow(line).map(textOf), width));
}
