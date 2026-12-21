import type { QueryReply } from "../bridge/protocol";

const rows = (count: number): string => `${count.toLocaleString("en-US")} ${count === 1 ? "row" : "rows"}`;

/**
 * Text in a table cell. A backslash goes first, so the one a pipe gains stays its own. A bracket,
 * a hash, a dollar sign and a backtick are escaped too, so a value never becomes a wikilink, a tag,
 * math or code in the note (M27-P3-9).
 */
function cell(value: string | null): string {
  if (value === null) return "NULL";
  return value.replaceAll("\\", "\\\\").replace(/[|[#$`]/g, "\\$&").replace(/\r\n|\r|\n/g, " ");
}

/** The Markdown table Insert Results as Table writes. */
export function resultTable(reply: QueryReply): string {
  const line = (values: readonly (string | null)[]): string => `| ${values.map(cell).join(" | ")} |\n`;
  const table = line(reply.columns) + `| ${reply.columns.map(() => "---").join(" | ")} |\n` + reply.rows.map(line).join("");
  return reply.truncated ? `${table}\nFirst ${rows(reply.rows.length)} of more.\n` : table;
}

/** A spreadsheet runs a value that starts like this, so an apostrophe keeps it text. */
const formula = /^[=+\-@\t\r]/;

function field(value: string | null): string {
  if (value === null) return "";
  const safe = formula.test(value) ? `'${value}` : value;
  return safe === "" || /[",\r\n\t]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** RFC 4180. A NULL is an empty field, and an empty string is quoted, so the two stay apart. */
export function resultCSV(reply: QueryReply): string {
  return [reply.columns, ...reply.rows].map((line) => `${line.map(field).join(",")}\r\n`).join("");
}

/** What the result's header says. */
export function resultLine(reply: QueryReply): string {
  if (reply.failure !== undefined) return reply.failure;
  if (reply.affected !== undefined && reply.columns.length === 0) return `${rows(reply.affected)} changed`;
  return reply.truncated ? `First ${rows(reply.rows.length)} of more` : rows(reply.rows.length);
}
