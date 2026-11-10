import { ensureSyntaxTree, foldedRanges, foldEffect } from "@codemirror/language";
import { EditorSelection, type EditorState, type TransactionSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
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
  const [first, second] = direction === "up" ? [theirs, ours] : [ours, theirs];

  const firstText = state.sliceDoc(first.from, first.to);
  const secondText = state.sliceDoc(second.from, second.to);
  const [firstContent, firstGap] = split(firstText);
  const [secondContent, secondGap] = split(secondText);
  const lead = secondContent.endsWith("\n") ? secondContent : `${secondContent}\n`;
  let insert = lead + firstGap + firstContent + secondGap;
  // A note that ended without a newline still does.
  if (!secondText.endsWith("\n") && insert.endsWith("\n")) insert = insert.slice(0, -1);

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
    userEvent: "move.section",
  };
}

export const moveSectionUp = (view: EditorView): boolean => run(view, "up");
export const moveSectionDown = (view: EditorView): boolean => run(view, "down");

function run(view: EditorView, direction: "up" | "down"): boolean {
  const spec = moveSection(view.state, direction);
  if (spec === null) return false;
  view.dispatch(spec);
  return true;
}
