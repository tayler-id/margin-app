import { syntaxTree } from "@codemirror/language";
import { type ChangeSpec, EditorSelection, type EditorState, type TransactionSpec } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";

const marker = /^([ \t]*)([-+*]|\d{1,9}[.)])([ \t]+)(\[[ xX]\][ \t]+)?/;
const item = /^([ \t]*)([-+*]|\d{1,9}[.)])[ \t]+(\[[ xX]\][ \t]+)?(.*)$/;
/** A pasted line that starts a fence, a heading, a quote or a table row keeps the paste one block. */
const block = /^[ \t]{0,3}(```|~~~|#{1,6}([ \t]|$)|>|\|)/;

interface Host {
  /** The item in the syntax tree, for renumbering the items after it. */
  node: SyntaxNode | null;
  indent: string;
  bullet: string;
  number: number | null;
  delimiter: string;
  space: string;
  box: string;
  /** Whether the caret sits right after the marker, where a pasted task box can go. */
  atStart: boolean;
  /** The column a nested item or a continuation line starts at. */
  content: number;
}

const width = (text: string) => text.replace(/\t/g, "    ").length;

function listItemAt(state: EditorState, pos: number): SyntaxNode | null {
  for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) {
    if (node.name === "ListItem") return node;
  }
  return null;
}

function hostAt(state: EditorState, from: number): Host | null {
  const line = state.doc.lineAt(from);
  const found = marker.exec(line.text);
  if (!found || from < line.from + found[0].length) return null;
  const [, indent = "", bullet = "-", space = " ", box] = found;
  const node = listItemAt(state, line.from + indent.length);
  const ordered = /^\d/.test(bullet);
  return {
    node,
    indent,
    bullet,
    number: ordered ? Number(bullet.slice(0, -1)) : null,
    delimiter: ordered ? bullet.slice(-1) : "",
    space,
    box: box === undefined ? "" : "[ ] ",
    atStart: from === line.from + found[0].length,
    content: width(indent) + bullet.length + space.length,
  };
}

/** The pasted text as lines in the list, the first without its marker, since it goes after the item's own. */
function asItems(host: Host, lines: string[]): { text: string; items: number } {
  const out: string[] = [];
  const levels: number[] = [];
  const contents: number[] = [];
  let items = 0;
  for (const line of lines) {
    if (line.trim() === "") continue;
    const found = item.exec(line);
    if (!found && levels.length > 0 && /^[ \t]/.test(line)) {
      out.push(" ".repeat(contents[levels.length - 1] ?? host.content) + line.trimStart());
      continue;
    }
    let depth = 0;
    let own = "-";
    let box = host.box;
    let text = line.trim();
    if (found) {
      const [, indent = "", bullet = "-", pastedBox, rest = ""] = found;
      const at = width(indent);
      while (levels.length > 0 && at < (levels.at(-1) ?? 0)) levels.pop();
      if (levels.length === 0 || at > (levels.at(-1) ?? 0)) levels.push(at);
      depth = levels.length - 1;
      own = bullet;
      if (pastedBox !== undefined) box = `[${pastedBox[1] === " " ? " " : "x"}] `;
      else if (depth > 0) box = "";
      text = rest;
    } else {
      levels.length = 0;
    }
    if (depth === 0) {
      const mark = host.number === null ? host.bullet : `${host.number + items}${host.delimiter}`;
      items += 1;
      contents[0] = width(host.indent) + mark.length + host.space.length;
      const first = host.box === "" && host.atStart ? `${box}${text}` : text;
      out.push(out.length === 0 ? first : `${host.indent}${mark}${host.space}${box}${text}`);
    } else {
      const start = contents[depth - 1] ?? host.content;
      contents[depth] = start + own.length + 1;
      out.push(`${" ".repeat(start)}${own} ${box}${text}`);
    }
  }
  return { text: out.join("\n"), items };
}

function renumbered(state: EditorState, host: Host, next: number, after: number): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  for (let sibling = host.node?.nextSibling ?? null; sibling; sibling = sibling.nextSibling) {
    if (sibling.name !== "ListItem") continue;
    const mark = sibling.getChild("ListMark");
    if (!mark || mark.from < after) continue;
    const digits = /^\d+/.exec(state.sliceDoc(mark.from, mark.to));
    if (!digits) break;
    const value = String(next);
    next += 1;
    if (digits[0] !== value) changes.push({ from: mark.from, to: mark.from + digits[0].length, insert: value });
  }
  return changes;
}

/**
 * A paste of several lines into a list item continues the list (M24.40). Each line becomes an
 * item with the item's marker, indent and task box, a pasted list's items take the list's marker
 * and keep their nesting, numbers go on from the item, and the items after it are renumbered.
 * Blank lines drop out. A paste that holds a fence, a heading, a quote or a table stays one block,
 * indented under the item. Null for one plain line, and when the caret is not in an item's text.
 */
export function listPaste(state: EditorState, pasted: string): { spec: TransactionSpec; inserted: number } | null {
  if (state.selection.ranges.length > 1) return null;
  const { from, to } = state.selection.main;
  const host = hostAt(state, from);
  if (!host) return null;
  const lines = pasted.replace(/\r\n?/g, "\n").split("\n");
  while (lines.length > 0 && (lines.at(-1) ?? "").trim() === "") lines.pop();
  const filled = lines.filter((line) => line.trim() !== "");
  // One plain line goes in as it is, spaces and all. One list line still takes the item's marker.
  if (filled.length === 0 || (filled.length === 1 && !item.test(filled[0] ?? ""))) return null;
  let insert: string;
  let items = 1;
  if (lines.some((line) => block.test(line))) {
    const pad = " ".repeat(host.content);
    insert = lines.map((line, n) => (n === 0 || line === "" ? line : pad + line)).join("\n");
  } else {
    ({ text: insert, items } = asItems(host, lines));
  }
  const changes: ChangeSpec[] = [{ from, to, insert }];
  if (host.number !== null) changes.push(...renumbered(state, host, host.number + items, to));
  return { spec: { changes, selection: EditorSelection.cursor(from + insert.length), scrollIntoView: true, userEvent: "input.paste" }, inserted: insert.length };
}
