import { ensureSyntaxTree, foldedRanges, foldEffect } from "@codemirror/language";
import { EditorSelection, type EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { authorship, restoreAuthorship } from "../ai/authorship";

const heading = /^(?:ATX|Setext)Heading([1-6])$/;

interface Heading {
  /** The start of the heading's line. */
  from: number;
  level: number;
}

interface Span {
  from: number;
  to: number;
}

/**
 * The note's headings, outside quotes and lists, in order. Null while the parse cannot reach the
 * note's end in time, since a section's end comes from the headings after it.
 */
function headingsOf(state: EditorState): Heading[] | null {
  const tree = ensureSyntaxTree(state, state.doc.length, 1000);
  if (tree === null) return null;
  const found: Heading[] = [];
  tree.iterate({
    enter: (node) => {
      const level = heading.exec(node.name)?.[1];
      if (level === undefined) return node.name === "Document";
      found.push({ from: state.doc.lineAt(node.from).from, level: Number(level) });
      return false;
    },
  });
  return found;
}

/** The section under heading `index`: its line to the next heading of its level or higher. */
function spanOf(headings: readonly Heading[], index: number, length: number): Span | null {
  const start = headings[index];
  if (start === undefined) return null;
  const next = headings.find((other, at) => at > index && other.level <= start.level);
  return { from: start.from, to: next?.from ?? length };
}

/** A section's text up to the newline ending its last line that holds anything, and the blank lines after. */
function split(text: string): [content: string, gap: string] {
  const blank = /\n(?:[ \t]*\n)*[ \t]*$/.exec(text);
  return blank === null ? [text, ""] : [text.slice(0, blank.index + 1), text.slice(blank.index + 1)];
}

/** Moves the caret's section past its sibling heading's section (M16.7). Null when there is none. */
export function moveSection(state: EditorState, direction: "up" | "down"): TransactionSpec | null {
  if (state.readOnly) return null;
  const headings = headingsOf(state);
  if (headings === null) return null;
  const { main } = state.selection;
  const index = headings.findLastIndex(({ from }) => from <= main.head);
  const level = headings[index]?.level;
  if (level === undefined) return null;
  const length = state.doc.length;
  // The sibling is the nearest heading of the same level with no heading of a higher level between.
  const sibling =
    direction === "up"
      ? headings.findLastIndex((other, at) => at < index && other.level <= level)
      : headings.findIndex((other, at) => at > index && other.level <= level);
  if (headings[sibling]?.level !== level) return null;
  const ours = spanOf(headings, index, length);
  const theirs = spanOf(headings, sibling, length);
  if (ours === null || theirs === null) return null;
  return direction === "up" ? swap(state, theirs, ours, direction, "move.section") : swap(state, ours, theirs, direction, "move.section");
}

/**
 * Two spans of the note that stand one after the other change places. Each is its text and the
 * blank lines after it, and the blank lines stay where they were. The caret, the folds and who
 * wrote what go with the span that moved, which is the second when it moves up and the first when
 * it moves down. `marks` are the marks of every item in the two spans, when they are a list's items.
 */
function swap(state: EditorState, first: Span, second: Span, direction: "up" | "down", userEvent: string, marks?: readonly Span[]): TransactionSpec {
  const { main } = state.selection;
  const length = state.doc.length;
  const firstText = state.sliceDoc(first.from, first.to);
  const secondText = state.sliceDoc(second.from, second.to);
  const [firstContent, firstGap] = split(firstText);
  const [secondContent, secondGap] = split(secondText);
  const lead = secondContent.endsWith("\n") ? secondContent : `${secondContent}\n`;
  let insert = lead + firstGap + firstContent + secondGap;
  // A note that ended without a newline still does.
  if (!secondText.endsWith("\n") && insert.endsWith("\n")) insert = insert.slice(0, -1);
  if (marks) {
    // Two items of one list differ in their marks only when the marks are numbers. Numbers of one
    // width stay where they stand and each takes the item that came to it, so the list still counts up.
    const texts = marks.map(({ from, to }) => state.sliceDoc(from, to));
    const places = [...marks.filter(({ from }) => from >= second.from).map(({ from }) => from - second.from), ...marks.filter(({ from }) => from < second.from).map(({ from }) => lead.length + firstGap.length + (from - first.from))];
    if (texts.every((text) => text.length === texts[0]?.length)) {
      for (const [order, at] of places.entries()) insert = insert.slice(0, at) + (texts[order] ?? "") + insert.slice(at + (texts[order]?.length ?? 0));
    }
  }

  // Each section's text: where it starts now, its length, where its last line that holds anything
  // ends, and where it starts after the move.
  const lastEnd = (from: number, content: string) => from + (content.endsWith("\n") ? content.length - 1 : content.length);
  const moves = [
    { from: second.from, length: secondContent.length, end: lastEnd(second.from, secondContent), start: first.from },
    { from: first.from, length: firstContent.length, end: lastEnd(first.from, firstContent), start: first.from + lead.length + firstGap.length },
  ] as const;
  const mine = moves[direction === "up" ? 0 : 1];
  // A caret in the blank lines after the section stays at the end of its text.
  const place = (pos: number) => mine.start + Math.max(0, Math.min(pos, mine.end) - mine.from);

  const folds: Span[] = [];
  foldedRanges(state).between(first.from, second.to, (from, to) => {
    for (const move of moves) {
      if (from >= move.from && to <= move.end) folds.push({ from: move.start + from - move.from, to: move.start + to - move.from });
    }
  });

  // Who wrote each part of the two sections goes with its text. The move keeps the note's length,
  // so text outside the two sections keeps its place.
  const written = state.field(authorship, false)?.spans ?? [];
  const spans = written.flatMap((span) => {
    const kept = [
      [0, first.from, 0],
      [second.to, length, 0],
      ...moves.map((move) => [move.from, move.from + move.length, move.start - move.from] as const),
    ] as const;
    return kept.flatMap(([from, to, shift]) => {
      const start = Math.max(span.from, from);
      const end = Math.min(span.to, to);
      return start < end ? [{ ...span, from: start + shift, to: end + shift }] : [];
    });
  });

  return {
    changes: { from: first.from, to: second.to, insert },
    selection: EditorSelection.single(place(main.anchor), place(main.head)),
    effects: [
      // The fold state adds them in one sorted batch.
      ...folds.sort((a, b) => a.from - b.from).map((fold) => foldEffect.of(fold)),
      ...(written.length > 0 ? [restoreAuthorship.of(spans.sort((a, b) => a.from - b.from))] : []),
    ],
    scrollIntoView: true,
    userEvent,
  };
}

/** The blocks that can change places with the one at a position, each as its lines with the blank lines after it, and which of them holds the position. */
export interface Siblings {
  readonly spans: readonly Span[];
  readonly index: number;
  /** Each item's mark, when the blocks are the items of a list. */
  readonly marks?: readonly Span[];
}

/** The sections of one level under the same heading above, for the heading whose line starts at `from`. */
function sectionsAt(state: EditorState, from: number): Siblings | null {
  const headings = headingsOf(state);
  const at = headings?.findIndex((one) => one.from === from) ?? -1;
  const own = headings?.[at];
  if (!headings || !own) return null;
  const above = headings.findLastIndex((other, index) => index < at && other.level < own.level);
  const below = headings.findIndex((other, index) => index > at && other.level < own.level);
  const end = headings[below]?.from ?? state.doc.length;
  const level = headings.filter((other, index) => index > above && (below < 0 || index < below) && other.level === own.level);
  return { spans: level.map((one, index) => ({ from: one.from, to: level[index + 1]?.from ?? end })), index: level.indexOf(own) };
}

/**
 * The blocks around the one at `pos` (M24.2, M24.61): the note's own blocks, or the items of the
 * list the position is in, or for a heading the sections beside its own. Null on a blank line
 * between blocks and in the front matter, which is no block and is never among them.
 */
export function siblingsAt(state: EditorState, pos: number): Siblings | null {
  const tree = ensureSyntaxTree(state, state.doc.length, 1000);
  if (tree === null) return null;
  // From where the line begins to hold anything, so the end of a line is still in its block. A blank line inside a block is in it too.
  const line = state.doc.lineAt(pos);
  let block: SyntaxNode | null = tree.resolveInner(line.from + (/\S/.exec(line.text)?.index ?? 0), 1);
  while (block && block.name !== "ListItem" && block.parent?.name !== "Document") block = block.parent;
  const parent = block?.parent;
  if (!block || !parent || block.name === "FrontMatter") return null;
  const start = (node: SyntaxNode): number => state.doc.lineAt(node.from).from;
  if (heading.test(block.name)) return sectionsAt(state, start(block));
  const around: SyntaxNode[] = [];
  for (let child = parent.firstChild; child; child = child.nextSibling) if (child.name !== "FrontMatter") around.push(child);
  const from = block.from;
  // The last block runs to the end of the note, and a list's last item to the end of the list's last line.
  const end = parent.name === "Document" ? state.doc.length : Math.min(state.doc.length, state.doc.lineAt(parent.to).to + 1);
  const marks = around.flatMap((node) => {
    const mark = node.getChild("ListMark");
    return mark ? [{ from: mark.from, to: mark.to }] : [];
  });
  return {
    spans: around.map((node, at) => ({ from: start(node), to: around[at + 1] ? start(around[at + 1] as SyntaxNode) : end })),
    index: around.findIndex((one) => one.from === from),
    ...(marks.length === around.length ? { marks } : {}),
  };
}

/**
 * Moves block `index` of the siblings to stand before block `gap`, or after the last when `gap`
 * is their number, as one change. Null when that is where it stands, and in a read-only note.
 */
export function moveTo(state: EditorState, { spans, index, marks }: Siblings, gap: number, userEvent = "move.block"): TransactionSpec | null {
  const moved = spans[index];
  if (state.readOnly || !moved || gap === index || gap === index + 1) return null;
  const up = gap < index;
  const [low, high] = up ? [gap, index] : [index, gap - 1];
  // A gap outside the blocks has no block at its edge, so nothing moves.
  const edge = spans[up ? low : high];
  if (!edge) return null;
  // The blocks it passes are one span, so one change of places takes it any distance.
  return up
    ? swap(state, { from: edge.from, to: moved.from }, moved, "up", userEvent, marks?.slice(low, high + 1))
    : swap(state, moved, { from: moved.to, to: edge.to }, "down", userEvent, marks?.slice(low, high + 1));
}

/**
 * Moves the block at the caret past the block beside it (M24.2): a paragraph, a code block, a
 * table, a quote or a whole list among the note's own blocks, a list item among the items of its
 * list, and on a heading its section. Null when there is nothing to move past.
 */
export function moveBlock(state: EditorState, direction: "up" | "down"): TransactionSpec | null {
  const found = siblingsAt(state, state.selection.main.head);
  return found && moveTo(state, found, direction === "up" ? found.index - 1 : found.index + 2);
}

export const moveBlockUp = (view: EditorView): boolean => runBlock(view, "up");
export const moveBlockDown = (view: EditorView): boolean => runBlock(view, "down");

function runBlock(view: EditorView, direction: "up" | "down"): boolean {
  const spec = moveBlock(view.state, direction);
  if (spec === null) return false;
  view.dispatch(spec);
  return true;
}

export const moveSectionUp = (view: EditorView): boolean => run(view, "up");
export const moveSectionDown = (view: EditorView): boolean => run(view, "down");

function run(view: EditorView, direction: "up" | "down"): boolean {
  const spec = moveSection(view.state, direction);
  if (spec === null) return false;
  view.dispatch(spec);
  return true;
}
