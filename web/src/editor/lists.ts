import { deleteMarkupBackward, insertNewlineContinueMarkupCommand } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type ChangeSpec, type EditorState, Prec, type Text, type Transaction } from "@codemirror/state";
import { type Command, keymap } from "@codemirror/view";

type Node = ReturnType<typeof syntaxTree>["topNode"];

// CodeMirror's default makes a tight two-item list loose on Enter in an empty second item. The
// spec ends the list instead, whichever item is empty.
const continueMarkup = insertNewlineContinueMarkupCommand({ nonTightLists: false });

function treeOf(state: EditorState) {
  return ensureSyntaxTree(state, state.doc.length, 200) ?? syntaxTree(state);
}

function isList(node: Node | null): node is Node {
  return node?.name === "BulletList" || node?.name === "OrderedList";
}

/** The parent list item of a list item, if it is nested. */
function parentItem(item: Node): Node | null {
  const parent = item.parent?.parent ?? null;
  return parent?.name === "ListItem" ? parent : null;
}

// Inside a quote, each line's QuoteMark sits between the list items as their sibling.
function step(node: Node, direction: "prev" | "next"): Node | null {
  return direction === "prev" ? node.prevSibling : node.nextSibling;
}

function itemSibling(item: Node, direction: "prev" | "next"): Node | null {
  for (let sibling = step(item, direction); sibling; sibling = step(sibling, direction)) {
    if (sibling.name === "ListItem") return sibling;
    if (sibling.name !== "QuoteMark") return null;
  }
  return null;
}

function lastChild(node: Node): Node | null {
  let child = node.lastChild;
  while (child?.name === "QuoteMark") child = child.prevSibling;
  return child;
}

/** The end of a line's quote markers and indentation, where its block content starts. */
function contentStart(line: { from: number; text: string }): number {
  return line.from + (/^[ \t>]*/.exec(line.text)?.[0].length ?? 0);
}

/** The innermost list item that holds this line's content, or null outside every list. */
function itemOnLine(state: EditorState, lineNumber: number): Node | null {
  const line = state.doc.line(lineNumber);
  for (let node: Node | null = treeOf(state).resolveInner(contentStart(line), 1); node; node = node.parent) {
    if (node.name === "FencedCode" || node.name === "CodeBlock") return null;
    if (node.name === "ListItem") return node;
  }
  return null;
}

function lastLine(doc: Text, node: Node) {
  const line = doc.lineAt(node.to);
  return line.from === node.to && node.to > node.from ? doc.lineAt(node.to - 1) : line;
}

/**
 * The list items the selection moves: each selected line's item, raised to its outermost
 * ancestor whose first line is selected too, so a parent carries its children. Sorted, with
 * items inside another selected item left out, or null when no selected line is in a list.
 */
function selectedItems(state: EditorState): Node[] | null {
  const found = new Map<number, Node>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    let last = state.doc.lineAt(range.to).number;
    if (last > first && state.doc.line(last).from === range.to) last -= 1;
    for (let n = first; n <= last; n += 1) {
      let item = itemOnLine(state, n);
      if (!item) continue;
      for (let up = parentItem(item); up && state.doc.lineAt(up.from).number >= first; up = parentItem(up)) item = up;
      found.set(item.from, item);
    }
  }
  const items = [...found.values()].sort((a, b) => a.from - b.from);
  if (items.length === 0) return null;
  return items.filter((item) => !items.some((other) => other !== item && other.from <= item.from && item.to <= other.to));
}

/** Runs of selected items that follow each other in one list. */
function runsOf(items: Node[]): Node[][] {
  const runs: Node[][] = [];
  for (const item of items) {
    const run = runs.at(-1);
    const previous = run?.at(-1);
    if (run && previous && itemSibling(item, "prev")?.from === previous.from) run.push(item);
    else runs.push([item]);
  }
  return runs;
}

/** The width of an item's marker and the spaces after it, which is where its content and children start. */
function markerWidth(doc: Text, item: Node): number {
  const line = doc.lineAt(item.from);
  const rest = line.text.slice(item.from - line.from);
  const match = /^(\d{1,9}[.)]|[-+*])( *)/.exec(rest);
  if (!match) return 2;
  const mark = match[1]?.length ?? 1;
  const spaces = match[2]?.length ?? 0;
  // An empty item, or content indented five or more, counts one space, as CommonMark does.
  if (spaces === 0 || spaces > 4 || mark + spaces === rest.length) return mark + 1;
  return mark + spaces;
}

function numberOf(doc: Text, item: Node): { value: number; from: number; to: number } | null {
  const digits = /^\d{1,9}/.exec(doc.sliceString(item.from, item.from + 9));
  return digits ? { value: Number(digits[0]), from: item.from, to: item.from + digits[0].length } : null;
}

/** The number an item placed right after `item` takes: one more, unless its list repeats a number, as in 1. 1. 1. */
function numberAfter(doc: Text, item: Node): number {
  const value = numberOf(doc, item)?.value ?? 0;
  const neighbor = itemSibling(item, "next") ?? itemSibling(item, "prev");
  return neighbor && numberOf(doc, neighbor)?.value === value ? value : value + 1;
}

function renumber(doc: Text, item: Node, value: number, changes: ChangeSpec[]): void {
  const number = numberOf(doc, item);
  if (number && number.value !== value) changes.push({ from: number.from, to: number.to, insert: String(value) });
}

/**
 * Renumbers the items after `last` from `next` while they count up by one from it, the way
 * CodeMirror renumbers on Enter, so a list numbered 1. 1. 1. keeps its numbers.
 */
function renumberFollowers(doc: Text, last: Node, next: number, changes: ChangeSpec[]): void {
  let previous = numberOf(doc, last)?.value;
  for (let item = itemSibling(last, "next"); item && previous !== undefined; item = itemSibling(item, "next")) {
    const value = numberOf(doc, item)?.value;
    if (value !== previous + 1) return;
    renumber(doc, item, next, changes);
    previous = value;
    next += 1;
  }
}

function eachLine(doc: Text, run: Node[], visit: (line: { from: number; text: string }, first: boolean) => void): void {
  const [head] = run;
  const tail = run.at(-1);
  if (!head || !tail) return;
  const from = doc.lineAt(head.from).number;
  const to = lastLine(doc, tail).number;
  for (let n = from; n <= to; n += 1) {
    const line = doc.line(n);
    if (/^[\s>]*$/.test(line.text)) continue;
    visit(line, n === from);
  }
}

function indentRun(doc: Text, run: Node[], changes: ChangeSpec[]): void {
  const [head] = run;
  const tail = run.at(-1);
  const previous = head && itemSibling(head, "prev");
  if (!head || !tail || !previous) return;
  const width = markerWidth(doc, previous);
  const column = head.from - doc.lineAt(head.from).from;
  const pad = " ".repeat(width);
  eachLine(doc, run, (line, first) => {
    const at = first ? column : Math.min(column, contentStart(line) - line.from);
    changes.push({ from: line.from + at, insert: pad });
  });
  if (head.parent?.name !== "OrderedList") return;
  const joined = lastChild(previous);
  const joinedLast = joined?.name === "OrderedList" ? lastChild(joined) : null;
  const base = joinedLast ? numberAfter(doc, joinedLast) : 1;
  const step = joinedLast && base === numberOf(doc, joinedLast)?.value ? 0 : 1;
  run.forEach((item, index) => renumber(doc, item, base + index * step, changes));
  const start = numberOf(doc, head)?.value;
  if (start !== undefined) renumberFollowers(doc, tail, start, changes);
}

function outdentRun(doc: Text, run: Node[], changes: ChangeSpec[]): void {
  const [head] = run;
  const tail = run.at(-1);
  const parent = head && parentItem(head);
  if (!head || !tail || !parent) return;
  const width = head.from - doc.lineAt(head.from).from - (parent.from - doc.lineAt(parent.from).from);
  eachLine(doc, run, (line) => {
    const lead = contentStart(line) - line.from;
    const quoted = line.text.slice(0, lead).lastIndexOf(">") + 1;
    const spaces = lead - quoted;
    const cut = Math.min(width, spaces);
    if (cut > 0) changes.push({ from: line.from + quoted, to: line.from + quoted + cut });
  });
  if (head.parent?.name !== "OrderedList") return;
  const start = numberOf(doc, head)?.value;
  if (start !== undefined) renumberFollowers(doc, tail, start, changes);
  const outer = numberOf(doc, parent)?.value;
  if (parent.parent?.name !== "OrderedList" || outer === undefined) return;
  const first = numberAfter(doc, parent);
  const step = first === outer ? 0 : 1;
  run.forEach((item, index) => renumber(doc, item, first + index * step, changes));
  renumberFollowers(doc, parent, first + run.length * step, changes);
}

function moveItems(state: EditorState, dispatch: (tr: Transaction) => void, indent: boolean): boolean {
  if (state.readOnly) return false;
  const items = selectedItems(state);
  if (items === null) {
    if (indent) dispatch(state.update(state.replaceSelection("\t"), { scrollIntoView: true, userEvent: "input" }));
    return true;
  }
  const changes: ChangeSpec[] = [];
  for (const run of runsOf(items)) {
    if (!isList(run[0]?.parent ?? null)) continue;
    if (indent) indentRun(state.doc, run, changes);
    else outdentRun(state.doc, run, changes);
  }
  if (changes.length > 0) dispatch(state.update({ changes, scrollIntoView: true, userEvent: indent ? "indent" : "delete.dedent" }));
  return true;
}

export const indentListItems: Command = ({ state, dispatch }) => moveItems(state, dispatch, true);
export const outdentListItems: Command = ({ state, dispatch }) => moveItems(state, dispatch, false);

/**
 * Enter continues a list, task list, numbered list or quote and ends it on an empty item. Tab and
 * ⇧Tab nest a list item under the one above it and move it back out, renumbering numbered lists.
 * Outside a list Tab types a tab and ⇧Tab does nothing, as in a Mac text view, so neither moves
 * focus out of the editor.
 */
export const listKeymap = Prec.high(
  keymap.of([
    { key: "Enter", run: continueMarkup },
    { key: "Backspace", run: deleteMarkupBackward },
    { key: "Tab", run: indentListItems, shift: outdentListItems },
  ]),
);
