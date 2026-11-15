import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState, StateEffect, StateField } from "@codemirror/state";
import { EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import { countText } from "./counts";
import { jumpListPanel } from "./list-panel";

export interface Heading {
  level: number;
  text: string;
  /** Where the heading's text ends, before any closing marks, which is where a jump puts the caret. */
  end: number;
}

/** A heading node's level and its text stripped of marks, which is empty for a heading with none. Null for any other node. */
export function readHeading(state: EditorState, node: SyntaxNodeRef): Heading | null {
  const atx = /^ATXHeading([1-6])$/.exec(node.name);
  const setext = /^SetextHeading([12])$/.exec(node.name);
  if (!atx && !setext) return null;
  const line = state.doc.lineAt(node.from);
  let from = line.from;
  let to = line.to;
  if (atx) {
    const marks = node.node.getChildren("HeaderMark");
    const open = marks[0];
    const close = marks.length > 1 ? marks.at(-1) : undefined;
    from = open ? open.to : node.from;
    to = close && close.from > from ? close.from : Math.min(node.to, line.to);
  }
  const raw = state.sliceDoc(from, to);
  return { level: Number((atx ?? setext)?.[1]), text: raw.trim(), end: from + raw.trimEnd().length };
}

/** The note's ATX and setext headings in order, with their text stripped of marks. */
export function headingsOf(state: EditorState): Heading[] {
  const tree = ensureSyntaxTree(state, state.doc.length, 500) ?? syntaxTree(state);
  const headings: Heading[] = [];
  tree.iterate({
    enter(node) {
      const heading = readHeading(state, node);
      if (!heading) return true;
      if (heading.text !== "") headings.push(heading);
      return false;
    },
  });
  return headings;
}

/** A heading with its section's word count, for the outline's row (M24.29). */
export interface CountedHeading extends Heading {
  detail?: string;
}

/** How many stretches of text the counts below counted afresh, which tests read. */
export const wordRecounts = { value: 0 };

/** Each stretch of text and its words, so an edit recounts only the stretch it changed. */
const wordsOf = new Map<string, number>();

function words(text: string): number {
  const known = wordsOf.get(text);
  if (known !== undefined) return known;
  wordRecounts.value += 1;
  if (wordsOf.size > 2000) wordsOf.clear();
  const counted = countText(text).words;
  wordsOf.set(text, counted);
  return counted;
}

/**
 * Each heading with its section's words as the footer counts them: from the line after the
 * heading, a setext heading's underline included, to the next heading of its level or above, so a
 * section's count holds its subsections'. A heading with no words is a bound but has no row.
 */
export function countedHeadings(state: EditorState): CountedHeading[] {
  const tree = ensureSyntaxTree(state, state.doc.length, 500) ?? syntaxTree(state);
  const found: { heading: Heading; line: number; body: number }[] = [];
  tree.iterate({
    enter(node) {
      const heading = readHeading(state, node);
      if (!heading) return true;
      const last = state.doc.lineAt(node.to);
      found.push({ heading, line: state.doc.lineAt(node.from).from, body: Math.min(last.to + 1, state.doc.length) });
      return false;
    },
  });
  // Each stretch runs from a heading's body to the next heading of any level. A section is its own
  // stretch, its subsections' stretches and their headings' words, summed through running totals.
  const stretch = found.map(({ body }, index) => words(state.sliceDoc(body, found[index + 1]?.line ?? state.doc.length)));
  const own = found.map(({ heading }) => words(heading.text));
  const ends = found.map(() => found.length);
  const open: number[] = [];
  found.forEach(({ heading }, index) => {
    while (open.length > 0 && (found[open.at(-1) ?? 0]?.heading.level ?? 0) >= heading.level) ends[open.pop() ?? 0] = index;
    open.push(index);
  });
  const running = (counts: readonly number[]) => {
    const sums = [0];
    for (const count of counts) sums.push((sums.at(-1) ?? 0) + count);
    return sums;
  };
  const stretches = running(stretch);
  const owns = running(own);
  return found.flatMap(({ heading }, index) => {
    if (heading.text === "") return [];
    const end = ends[index] ?? found.length;
    const count = (stretches[end] ?? 0) - (stretches[index] ?? 0) + (owns[end] ?? 0) - (owns[index + 1] ?? 0);
    return [count === 0 ? heading : { ...heading, detail: count === 1 ? "1 word" : `${count.toLocaleString("en-US")} words` }];
  });
}

const showOutline = StateEffect.define<boolean>();

const outlineOpen = StateField.define<boolean>({
  create: () => false,
  update(open, transaction) {
    for (const effect of transaction.effects) if (effect.is(showOutline)) open = effect.value;
    return open;
  },
  provide: (field) => showPanel.from(field, (open) => (open ? createOutline : null)),
});

export function closeOutline(view: EditorView): boolean {
  if (!view.state.field(outlineOpen)) return false;
  view.dispatch({ effects: showOutline.of(false) });
  view.focus();
  return true;
}

/** ⌘⇧O: opens the outline with the caret in its filter. */
export function openOutline(view: EditorView): boolean {
  if (!view.state.field(outlineOpen)) view.dispatch({ effects: showOutline.of(true) });
  const filter = getPanel(view, createOutline)?.dom.querySelector("input");
  filter?.focus();
  filter?.select();
  return true;
}

/** The note's headings above the editor. A jump puts the caret at the end of a heading's text. */
function createOutline(view: EditorView): Panel {
  return jumpListPanel<CountedHeading>(view, {
    placeholder: "Jump to heading",
    label: "Headings",
    rows: countedHeadings,
    none: "No headings",
    noMatch: "No matching headings",
    jump: (heading) => {
      view.dispatch({
        selection: EditorSelection.cursor(heading.end),
        effects: [showOutline.of(false), EditorView.scrollIntoView(heading.end, { y: "start", yMargin: 24 })],
      });
      view.focus();
    },
    close: () => closeOutline(view),
  });
}

/** The outline's state. Its keys are rows of the table in shortcuts.ts. */
export const outlineInNote = [outlineOpen];
