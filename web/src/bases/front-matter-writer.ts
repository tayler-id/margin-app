import type { PropertyValue } from "./properties";

/** One change to a note's text, in the shape CodeMirror's `changes` takes. */
export interface TextEdit {
  from: number;
  to: number;
  insert: string;
}

interface Line {
  from: number;
  /** Where the line's text ends, before any `\r\n` or `\n`. */
  end: number;
  /** Where the next line starts. */
  next: number;
  text: string;
}

interface Front {
  newline: string;
  lines: Line[];
  /** Where the closing `---` line starts. */
  close: number;
}

/** The note's YAML front matter as lines with their offsets, or undefined when it has none. */
function frontOf(text: string): Front | "toml" | undefined {
  const open = /^(---|\+\+\+)[ \t]*(\r?\n)/.exec(text);
  if (!open) return undefined;
  const mark = open[1] ?? "---";
  const lines: Line[] = [];
  let at = open[0].length;
  while (at <= text.length) {
    const nl = text.indexOf("\n", at);
    const next = nl < 0 ? text.length : nl + 1;
    const end = nl < 0 ? text.length : nl > at && text[nl - 1] === "\r" ? nl - 1 : nl;
    const line = text.slice(at, end);
    if (line.startsWith(mark) && /^[ \t]*$/.test(line.slice(3))) return mark === "+++" ? "toml" : { newline: open[2] ?? "\n", lines, close: at };
    lines.push({ from: at, end, next, text: line });
    if (nl < 0) break;
    at = next;
  }
  return undefined;
}

const plainKey = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;
const special = /^(?:~|null|Null|NULL|true|True|TRUE|false|False|FALSE|[-+]?[0-9]+|0o[0-7]+|0x[0-9a-fA-F]+|[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)(?:[eE][-+]?[0-9]+)?|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/;

/** Text YAML reads back as the same text when written bare. Anything else goes in double quotes. */
function bare(text: string): boolean {
  return text !== "" && text.trim() === text && !/^[-?:,[\]{}#&*!|>'"%@`]/.test(text) && !/[,[\]{}\n]|: |:$| #/.test(text) && !controls.test(text) && !special.test(text);
}

/** Control characters other than tab, which YAML refuses bare and folds a line break out of. */
const controls = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f]/;

/** JSON's quoting, which YAML's double quotes read, with the C1 controls JSON leaves as they are escaped too. */
const doubleQuoted = (text: string): string => JSON.stringify(text).replace(/[\u007f-\u009f]/g, (found) => `\\u${found.charCodeAt(0).toString(16).padStart(4, "0")}`);

function scalar(value: PropertyValue): string {
  if ("text" in value) return bare(value.text) ? value.text : doubleQuoted(value.text);
  if ("number" in value) return String(value.number);
  if ("bool" in value) return String(value.bool);
  if ("date" in value) return value.date;
  return `[${value.list.map(scalar).join(", ")}]`;
}

const keyText = (key: string) => (plainKey.test(key) ? key : doubleQuoted(key));

/** The key a top-level line names, and where its value can start, or undefined for any other line. */
function keyOf(line: string): { key: string; colon: number } | undefined {
  if (/^[ \t#-]/.test(line) || line.trim() === "") return undefined;
  const quoted = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')[ \t]*:/.exec(line);
  if (quoted) {
    const raw = quoted[1] ?? "";
    const key = raw.startsWith('"') ? (JSON.parse(raw) as string) : raw.slice(1, -1).replaceAll("''", "'");
    return { key, colon: quoted[0].length };
  }
  const plain = /^([^:#]*?)[ \t]*:(?=[ \t]|$)/.exec(line);
  return plain ? { key: plain[1] ?? "", colon: plain[0].length } : undefined;
}

/** Where a key's line sits, the lines under it that belong to its value, and its value's span. */
function locate(front: Front, key: string) {
  const index = front.lines.findIndex((line) => keyOf(line.text)?.key === key);
  const line = front.lines[index];
  const found = line && keyOf(line.text);
  if (!line || !found) return undefined;
  let last = index;
  while (last + 1 < front.lines.length) {
    const below = front.lines[last + 1]?.text ?? "";
    if (/^[ \t]/.test(below) || below.startsWith("- ") || below === "-" || below.trim() === "") last += 1;
    else break;
  }
  while (last > index && (front.lines[last]?.text.trim() ?? "") === "") last -= 1;
  const children = front.lines.slice(index + 1, last + 1);
  const colon = line.from + found.colon;
  const rest = line.text.slice(found.colon);
  const lead = rest.length - rest.replace(/^[ \t]+/, "").length;
  const value = rest.slice(lead);
  return { index, line, last: front.lines[last] ?? line, children, colon, start: colon + lead, value };
}

/**
 * Sets one key in a note's YAML front matter (D30). Only that value's bytes change: comments, spacing,
 * order and line ends stay. A key the note lacks goes before the closing line, and a note with no
 * front matter gains it. TOML front matter is left for the source, so this answers null there.
 */
export function setProperty(text: string, key: string, value: PropertyValue): TextEdit | null {
  const front = frontOf(text);
  if (front === "toml") return null;
  if (!front) {
    const newline = /\r\n/.test(text.slice(0, text.indexOf("\n") + 1)) ? "\r\n" : "\n";
    return { from: 0, to: 0, insert: `---${newline}${keyText(key)}: ${scalar(value)}${newline}---${newline}` };
  }
  const place = locate(front, key);
  if (!place) return { from: front.close, to: front.close, insert: `${keyText(key)}: ${scalar(value)}${front.newline}` };
  const { line, last, children, colon, start, value: written } = place;
  const listLines = children.filter((child) => child.text.trim() !== "");
  const blockList = written === "" && listLines.length > 0 && listLines.every((child) => /^[ \t]*- |^[ \t]*-$/.test(child.text));
  if (blockList && "list" in value) {
    const indent = /^[ \t]*/.exec(listLines[0]?.text ?? "")?.[0] ?? "  ";
    return { from: colon, to: last.end, insert: value.list.map((item) => `${front.newline}${indent}- ${scalar(item)}`).join("") };
  }
  if (written === "" || written.startsWith("#") || /^[|>]/.test(written)) {
    const to = children.length > 0 ? last.end : written === "" ? line.end : start;
    if (/^[|>]/.test(written)) return { from: start, to: last.end, insert: scalar(value) };
    return { from: colon, to, insert: ` ${scalar(value)}${written.startsWith("#") && children.length === 0 ? " " : ""}` };
  }
  // A value that runs onto the lines under its key is one value, a flow list, a quoted string or
  // folded text, so it goes whole and none of it stays behind.
  if (children.length > 0) return { from: start, to: last.end, insert: scalar(value) };
  let length: number;
  if (written.startsWith("[") || written.startsWith("{")) length = flowEnd(written);
  else if (written.startsWith('"') || written.startsWith("'")) length = quotedEnd(written, 0);
  else length = written.replace(/[ \t]+#.*$/, "").replace(/[ \t]+$/, "").length;
  return { from: start, to: start + length, insert: scalar(value) };
}

/** Past the quoted string at `at`, or the end of `text` when it never closes. */
function quotedEnd(text: string, at: number): number {
  const found = (text[at] === '"' ? /^"(?:[^"\\]|\\.)*"/ : /^'(?:[^']|'')*'/).exec(text.slice(at));
  return found ? at + found[0].length : text.length;
}

/** Past the bracket that closes the flow list or map `text` starts with, so a comment after it stays. */
function flowEnd(text: string): number {
  let depth = 0;
  // A quote opens a quoted string only where a flow item or value starts, so the ' in [it's] is text.
  let itemStart = true;
  for (let at = 0; at < text.length; at += 1) {
    const ch = text[at];
    if ((ch === '"' || ch === "'") && itemStart) {
      at = quotedEnd(text, at) - 1;
      itemStart = false;
    } else if (ch === "[" || ch === "{") {
      depth += 1;
      itemStart = true;
    } else if (ch === "]" || ch === "}") {
      depth -= 1;
      if (depth === 0) return at + 1;
      itemStart = false;
    } else if (ch === "," || (ch === ":" && (text[at + 1] === " " || text[at + 1] === "\t"))) {
      // After a comma, or after a map key's colon and space, a value starts.
      itemStart = true;
    } else if (ch !== " " && ch !== "\t") {
      itemStart = false;
    }
  }
  return text.length;
}

/** What a typed value reads as: a number or a day by its shape, and otherwise text. */
/**
 * Add Front Matter's edit and where the caret goes after it. A note with none gains an empty block
 * at its top, both lines, since one `---` alone is a rule, and the caret goes inside. A note with
 * front matter keeps it, and the caret goes to the end of its last line, where the next key is typed.
 */
export function frontMatterPlace(text: string): { edit: TextEdit | null; caret: number } {
  const front = frontOf(text);
  if (front === "toml") return { edit: null, caret: text.indexOf("\n") + 1 };
  if (front) {
    const last = front.lines.at(-1);
    return last ? { edit: null, caret: last.end } : { edit: { from: front.close, to: front.close, insert: front.newline }, caret: front.close };
  }
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const gap = text === "" || text.startsWith(newline) ? "" : newline;
  return { edit: { from: 0, to: 0, insert: `---${newline}${newline}---${newline}${gap}` }, caret: 3 + newline.length };
}

export function typed(text: string): PropertyValue {
  const trimmed = text.trim();
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return { number: Number(trimmed) };
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return { date: trimmed };
  return { text };
}

/** Takes one key's lines out of a note's YAML front matter, its value's lines with it. */
export function removeProperty(text: string, key: string): TextEdit | null {
  const front = frontOf(text);
  if (!front || front === "toml") return null;
  const place = locate(front, key);
  return place ? { from: place.line.from, to: place.last.next, insert: "" } : null;
}
