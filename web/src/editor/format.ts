import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { type ChangeSpec, EditorSelection, type EditorState, type Line } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import { taskToggle } from "../preview/clicks";

export type InlineMarker = "**" | "*" | "~~" | "`";

/** How many `char` sit in a row in `text`, counted from its start or its end. */
function run(text: string, char: string, fromEnd: boolean): number {
  let count = 0;
  for (let i = fromEnd ? text.length - 1 : 0; i >= 0 && i < text.length && text[i] === char; i += fromEnd ? -1 : 1) count += 1;
  return count;
}

/**
 * Whether a run of asterisks, tildes or backticks holds `marker`. A run of three asterisks holds
 * bold and italic both, so ⌘I on ***a*** leaves **a** and ⌘B leaves *a*.
 */
function holds(marker: InlineMarker, length: number): boolean {
  if (marker === "*") return length % 2 === 1;
  if (marker === "`") return length >= 1;
  return length >= 2;
}

/**
 * Wraps each selection in `marker`, or takes the marker off when the selection sits inside it or
 * starts and ends with it. Whitespace at the selection's edges stays outside the markers, since
 * `**a **` is not bold. An empty selection gets a pair of markers with the caret between them, and
 * the caret between an empty pair takes the pair away.
 */
export function toggleInline(marker: InlineMarker): Command {
  const [char = "*"] = marker;
  const size = marker.length;
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const { doc } = state;
    dispatch(
      state.update(
        state.changeByRange((range) => {
          const text = doc.sliceString(range.from, range.to);
          const from = range.from + (text.length - text.trimStart().length);
          const to = Math.max(from, range.to - (text.length - text.trimEnd().length));
          const before = run(doc.sliceString(Math.max(0, from - 3), from), char, true);
          const after = run(doc.sliceString(to, Math.min(doc.length, to + 3)), char, false);
          if (from === to) {
            if (holds(marker, before) && holds(marker, after)) {
              return { changes: { from: from - size, to: to + size }, range: EditorSelection.cursor(from - size) };
            }
            return { changes: { from, insert: marker + marker }, range: EditorSelection.cursor(from + size) };
          }
          const inner = doc.sliceString(from, to);
          const lead = run(inner, char, false);
          const trail = run(inner, char, true);
          if (holds(marker, Math.min(lead, trail)) && lead + trail < inner.length) {
            return {
              changes: [
                { from, to: from + size },
                { from: to - size, to },
              ],
              range: EditorSelection.range(from, to - 2 * size),
            };
          }
          if (holds(marker, Math.min(before, after))) {
            return {
              changes: [
                { from: from - size, to: from },
                { from: to, to: to + size },
              ],
              range: EditorSelection.range(from - size, to - size),
            };
          }
          return {
            changes: [
              { from, insert: marker },
              { from: to, insert: marker },
            ],
            range: EditorSelection.range(from + size, to + size),
          };
        }),
        { scrollIntoView: true, userEvent: "input.format" },
      ),
    );
    return true;
  };
}

/** Every line a selection touches, once, in order. A selection that ends at a line's start leaves that line out. */
function selectedLines(state: EditorState): Line[] {
  const lines = new Map<number, Line>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    let last = state.doc.lineAt(range.to).number;
    if (last > first && state.doc.line(last).from === range.to) last -= 1;
    for (let n = first; n <= last; n += 1) lines.set(n, state.doc.line(n));
  }
  return [...lines.values()].sort((a, b) => a.number - b.number);
}

/** Whether `line` is in a fenced or indented code block, whose lines the heading and list commands pass by (M7-P2-5). */
function inCode(state: EditorState, line: Line): boolean {
  const tree = ensureSyntaxTree(state, line.to, 200) ?? syntaxTree(state);
  // An indented block's node starts after its indent.
  const start = line.from + line.text.length - line.text.trimStart().length;
  for (let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(start, 1); node; node = node.parent) {
    if (node.name === "FencedCode" || node.name === "CodeBlock") return true;
  }
  return false;
}

function blank(line: Line): boolean {
  return /^[\s>]*$/.test(line.text);
}

function applyLines(state: EditorState, dispatch: Parameters<Command>[0]["dispatch"], changes: ChangeSpec[]): boolean {
  if (changes.length > 0) dispatch(state.update({ changes, scrollIntoView: true, userEvent: "input.format" }));
  return true;
}

const fenceLine = /^ {0,3}(`{3,}|~{3,})/;

/**
 * Fences the selected lines as a code block. Inside a fenced block it takes the block's fences
 * off instead, so ⌘⇧K toggles.
 */
export const toggleFence: Command = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const lines = selectedLines(state);
  const first = lines[0];
  const last = lines.at(-1);
  if (!first || !last) return false;
  const tree = ensureSyntaxTree(state, last.to, 200) ?? syntaxTree(state);
  for (let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(first.from, 1); node; node = node.parent) {
    if (node.name !== "FencedCode") continue;
    const open = state.doc.lineAt(node.from);
    const close = state.doc.lineAt(node.to);
    const changes: ChangeSpec[] = [{ from: open.from, to: Math.min(open.to + 1, state.doc.length) }];
    if (close.number > open.number && fenceLine.test(close.text)) changes.push({ from: close.from - 1, to: close.to });
    return applyLines(state, dispatch, changes);
  }
  // A fence inside the selection would close one of the same length around it (M7-P3-4).
  const longest = Math.max(0, ...(state.sliceDoc(first.from, last.to).match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  dispatch(
    state.update({
      changes: [
        { from: first.from, insert: `${fence}\n` },
        { from: last.to, insert: `\n${fence}` },
      ],
      selection: EditorSelection.create(state.selection.ranges.map((range) => EditorSelection.range(range.anchor + fence.length + 1, range.head + fence.length + 1)), state.selection.mainIndex),
      scrollIntoView: true,
      userEvent: "input.format",
    }),
  );
  return true;
};

// A line's quote marks and indentation, then its list marker and task box, if any.
const linePrefix = /^((?:[ \t]*>[ \t]?)*[ \t]*)(?:(?:([-+*])|(\d{1,9})([.)]))(?:[ \t]+|$)(?:(\[[ xX]\])(?:[ \t]+|$))?)?/;

interface ParsedLine {
  /** Where the list marker starts, after quote marks and indentation. */
  markFrom: number;
  /** Where the line's content starts, after the list marker and task box. */
  contentFrom: number;
  kind: "plain" | "bullet" | "ordered" | "task";
  bullet: string | undefined;
  number: number | undefined;
}

function parse(line: Line): ParsedLine {
  const match = linePrefix.exec(line.text);
  const prefix = match?.[1] ?? "";
  const bullet = match?.[2];
  const digits = match?.[3];
  const task = match?.[5] !== undefined;
  return {
    markFrom: line.from + prefix.length,
    contentFrom: line.from + (match?.[0].length ?? 0),
    kind: task ? "task" : bullet ? "bullet" : digits ? "ordered" : "plain",
    bullet,
    number: digits === undefined ? undefined : Number(digits),
  };
}

const headingMarks = /^(#{1,6})(?:[ \t]+|$)/;

/** Sets each selected line to heading `level`, or to a paragraph for 0. List marks and quote marks stay in front. */
export function setHeading(level: number): Command {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const changes: ChangeSpec[] = [];
    for (const line of selectedLines(state)) {
      if (blank(line) || inCode(state, line)) continue;
      const { contentFrom } = parse(line);
      const rest = line.text.slice(contentFrom - line.from);
      const spaces = /^ {0,3}/.exec(rest)?.[0].length ?? 0;
      const marks = headingMarks.exec(rest.slice(spaces));
      const from = contentFrom + spaces;
      const to = from + (marks?.[0].length ?? 0);
      const insert = level === 0 ? "" : `${"#".repeat(level)} `;
      if (state.sliceDoc(from, to) !== insert) changes.push({ from, to, insert });
    }
    return applyLines(state, dispatch, changes);
  };
}

export type ListKind = "bullet" | "ordered" | "task";

/**
 * Makes the selected lines a bullet list, a numbered list or task items. When every selected line
 * already is one, it takes the list marks off instead. A numbered line continues the numbered
 * item right above the selection, and a task keeps the line's bullet or number.
 */
export function toggleList(kind: ListKind): Command {
  return ({ state, dispatch }) => {
    if (state.readOnly) return false;
    const lines = selectedLines(state).filter((line) => !blank(line) && !inCode(state, line));
    const parsed = lines.map(parse);
    const changes: ChangeSpec[] = [];
    if (parsed.length > 0 && parsed.every((line) => line.kind === kind)) {
      for (const line of parsed) changes.push({ from: line.markFrom, to: line.contentFrom });
      return applyLines(state, dispatch, changes);
    }
    const first = lines[0];
    const above = first && first.number > 1 ? parse(state.doc.line(first.number - 1)) : undefined;
    let next = above?.kind === "ordered" && above.number !== undefined ? above.number + 1 : 1;
    for (const line of parsed) {
      let insert: string;
      if (kind === "bullet") insert = `${line.bullet ?? "-"} `;
      else if (kind === "ordered") insert = `${next++}. `;
      else if (line.kind === "ordered") insert = `${line.number ?? 1}. [ ] `;
      else insert = `${line.bullet ?? "-"} [ ] `;
      if (state.sliceDoc(line.markFrom, line.contentFrom) !== insert) changes.push({ from: line.markFrom, to: line.contentFrom, insert });
    }
    return applyLines(state, dispatch, changes);
  };
}

/** Toggles the task checkbox on each selected line that holds a task item. */
export const toggleTaskBox: Command = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const changes: ChangeSpec[] = [];
  for (const line of selectedLines(state)) {
    const toggle = taskToggle(line.text);
    if (toggle) changes.push({ from: line.from + toggle.at, to: line.from + toggle.at + 1, insert: toggle.insert });
  }
  return applyLines(state, dispatch, changes);
};

const bareURL = /^(?:https?:\/\/|mailto:|www\.)\S+$/;

/** The link target for `text` when it is a lone URL, with `https://` in front of a bare `www.`, or undefined. */
export function linkTarget(text: string): string | undefined {
  const url = text.trim();
  if (!bareURL.test(url)) return undefined;
  return url.startsWith("www.") ? `https://${url}` : url;
}

const wholeLink = /^\[([^\]\n]*)\]\([^)\n]*\)$/;

/**
 * ⌘K. A selection becomes a link's text with the caret in the empty URL slot, and a selected URL
 * becomes both, with its text selected to type over. A selected link, or a link's selected text,
 * loses the link and keeps the text selected. An empty selection inserts `[]()` with the caret in
 * the text slot.
 */
export const toggleLink: Command = ({ state, dispatch }) => {
  if (state.readOnly) return false;
  const { doc } = state;
  dispatch(
    state.update(
      state.changeByRange((range) => {
        const text = doc.sliceString(range.from, range.to);
        const from = range.from + (text.length - text.trimStart().length);
        const to = Math.max(from, range.to - (text.length - text.trimEnd().length));
        if (from === to) return { changes: { from, insert: "[]()" }, range: EditorSelection.cursor(from + 1) };
        const selected = doc.sliceString(from, to);
        const whole = wholeLink.exec(selected);
        if (whole) {
          const label = whole[1] ?? "";
          return { changes: { from, to, insert: label }, range: EditorSelection.range(from, from + label.length) };
        }
        const line = doc.lineAt(to);
        const close = doc.sliceString(from - 1, from) === "[" && doc.sliceString(to, to + 2) === "](" ? line.text.indexOf(")", to + 2 - line.from) : -1;
        if (close >= 0) {
          return {
            changes: [
              { from: from - 1, to: from },
              { from: to, to: line.from + close + 1 },
            ],
            range: EditorSelection.range(from - 1, to - 1),
          };
        }
        const target = linkTarget(selected);
        if (target) {
          return {
            changes: [
              { from, insert: "[" },
              { from: to, insert: `](${target})` },
            ],
            range: EditorSelection.range(from + 1, to + 1),
          };
        }
        return {
          changes: [
            { from, insert: "[" },
            { from: to, insert: "]()" },
          ],
          range: EditorSelection.cursor(to + 3),
        };
      }),
      { scrollIntoView: true, userEvent: "input.format" },
    ),
  );
  return true;
};
