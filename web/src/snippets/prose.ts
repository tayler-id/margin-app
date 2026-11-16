import type { Snippet } from "./builtin";
import { parseSnippet } from "./parse";

/**
 * Margin's own prose short forms (M39.17). Each starts with `;`, as the spec advises for a prose
 * trigger, so no word of a note's text can set one off. A table, task or list takes a size after
 * its name, as Emmet's `li*3` does.
 */

export const tableLimit = { columns: 12, rows: 50 } as const;
export const listLimit = 50;

const fixed: Readonly<Record<string, readonly [name: string, body: string]>> = {
  ";link": ["Web link", "[${1:text}](${2:https://})$0"],
  ";img": ["Image", "![${1:alt text}](${2:image.png})$0"],
  ";code": ["Code block", "```${1|js,ts,sql,html,css,json,sh,python,swift,calc,mermaid|}\n$0\n```"],
  ";callout": ["Callout", "> [!${1|note,tip,important,warning,caution|}] ${2:Title}\n> $0"],
  ";math": ["Math block", "$$\n$0\n$$"],
  ";date": ["Date", "$DATE"],
  ";time": ["Time", "$TIME"],
};

function table(columns: number, rows: number): string {
  const line = (cells: readonly string[]): string => `| ${cells.join(" | ")} |`;
  const head = line(Array.from({ length: columns }, (_, n) => `\${${n + 1}:Column ${n + 1}}`));
  const rule = line(Array.from({ length: columns }, () => "---"));
  const body = Array.from({ length: rows }, (_, row) => line(Array.from({ length: columns }, (_, n) => (row === 0 && n === 0 ? "$0" : ""))));
  return [head, rule, ...body].join("\n");
}

/** `count` lines that each start with `mark` of the line's number, with Tab moving down them and ending on the last. */
function items(count: number, mark: (n: number) => string): string {
  return Array.from({ length: count }, (_, n) => `${mark(n + 1)}${n + 1 === count ? "$0" : `$${n + 1}`}`).join("\n");
}

const size = (digits: string | undefined, fallback: number, limit: number): number | null => {
  if (digits === undefined) return fallback;
  const n = Number(digits);
  return n >= 1 && n <= limit ? n : null;
};

const snippet = (name: string, trigger: string, body: string): Snippet => ({ name, trigger, parts: parseSnippet(body), scope: "prose" });

/**
 * The short form that ends `lineBefore`, the line's text up to the caret, or null. `firstLine`
 * says the line is the note's first, the one place front matter can start.
 */
export function shortFormAt(lineBefore: string, firstLine: boolean): Snippet | null {
  if (firstLine && lineBefore === ";fm") return snippet("Front matter", ";fm", "---\ntags: [$1]\n---\n$0");
  const counted = /;(table|task|ul|ol)(?:([1-9]\d{0,2})(?:x([1-9]\d{0,2}))?)?$/.exec(lineBefore);
  if (counted) {
    const [trigger, kind, first, second] = counted;
    if (kind === "table") {
      const columns = size(first, 2, tableLimit.columns);
      const rows = size(second, 2, tableLimit.rows);
      return columns && rows ? snippet("Table", trigger, table(columns, rows)) : null;
    }
    if (second !== undefined) return null;
    const count = size(first, kind === "task" ? 1 : 0, listLimit);
    if (!count) return null;
    if (kind === "task") return snippet("Tasks", trigger, items(count, () => "- [ ] "));
    return snippet(kind === "ul" ? "Bullet list" : "Numbered list", trigger, items(count, (n) => (kind === "ul" ? "- " : `${n}. `)));
  }
  const found = Object.keys(fixed).find((trigger) => lineBefore.endsWith(trigger));
  const entry = found === undefined ? undefined : fixed[found];
  return found && entry ? snippet(entry[0], found, entry[1]) : null;
}

/** The short forms on Short Forms Cheat Sheet, by section, each with what it is for. */
export const shortFormSections: readonly { readonly title: string; readonly rows: readonly { readonly said: string; readonly note: string }[] }[] = [
  {
    title: "Tables",
    rows: [
      { said: ";table", note: "Two columns and two rows. Tab steps through the headings to the first cell" },
      { said: ";table3x2", note: `Columns by rows, up to ${tableLimit.columns} by ${tableLimit.rows}` },
      { said: ";table3", note: "Three columns and two rows" },
    ],
  },
  {
    title: "Lists and tasks",
    rows: [
      { said: ";task", note: "An open task" },
      { said: ";task3", note: `Three open tasks, up to ${listLimit}. Tab moves down them` },
      { said: ";ul3", note: `A bullet list of three, up to ${listLimit}` },
      { said: ";ol3", note: `A numbered list of three, up to ${listLimit}` },
    ],
  },
  {
    title: "Links",
    rows: [
      { said: ";link", note: "A web link. Tab goes from the text to the address" },
      { said: ";img", note: "An image. Tab goes from the alt text to the file" },
    ],
  },
  {
    title: "Blocks",
    rows: [
      { said: ";code", note: "A code block. Its language offers a list" },
      { said: ";callout", note: "A callout. Its kind offers a list" },
      { said: ";math", note: "A math block, drawn in the preview" },
      { said: ";fm", note: "Front matter, on the first line of a note" },
    ],
  },
  {
    title: "Date and time",
    rows: [
      { said: ";date", note: "Today's date" },
      { said: ";time", note: "The time now" },
    ],
  },
];
