import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import type { HeadingEdit } from "../bridge/protocol";
import { readHeading } from "./outline";

/** A section to move to its own note (M24.18): where it sits, the new note's text, and its headings' text, its own first. */
export interface MovedSection {
  from: number;
  to: number;
  body: string;
  headings: string[];
}

export interface Found {
  level: number;
  text: string;
  /** Where the heading's line starts. */
  line: number;
  /** The run of # that opens an ATX heading, or a Setext heading's underline. */
  mark: { from: number; to: number; atx: boolean } | null;
}

/** The note's headings outside quotes and lists, as Move block reads sections. */
export function headingsIn(state: EditorState): Found[] {
  const found: Found[] = [];
  (ensureSyntaxTree(state, state.doc.length, 500) ?? syntaxTree(state)).iterate({
    enter: (node) => {
      const heading = readHeading(state, node);
      if (!heading) return node.name === "Document";
      // An ATX heading's first mark opens it, and a Setext heading's one mark is its underline.
      const mark = node.node.getChildren("HeaderMark")[0];
      const atx = node.name.startsWith("ATX");
      found.push({ level: heading.level, text: heading.text, line: state.doc.lineAt(node.from).from, mark: mark ? { from: mark.from, to: mark.to, atx } : null });
      return false;
    },
  });
  return found;
}

/**
 * The section the caret is in: its heading's line through the line before the next heading of
 * its level or higher, or the note's end. The new note's text is the section with its headings
 * raised so its own heading is level 1, and with no blank lines at its end. Null above the first
 * heading, in a note of none, and in a section whose heading has no text.
 */
export function sectionToMove(state: EditorState, pos: number): MovedSection | null {
  const headings = headingsIn(state);
  const index = headings.findLastIndex(({ line }) => line <= pos);
  const top = headings[index];
  if (!top || top.text === "") return null;
  const next = headings.findIndex((heading, at) => at > index && heading.level <= top.level);
  const from = top.line;
  const to = next < 0 ? state.doc.length : (headings[next]?.line ?? state.doc.length);
  const inside = headings.slice(index, next < 0 ? undefined : next);
  const shift = top.level - 1;
  let body = state.sliceDoc(from, to);
  // From the last heading back, so earlier offsets hold.
  for (const { level, mark } of [...inside].reverse()) {
    if (!mark) continue;
    const raised = level - shift;
    const start = mark.from - from;
    const end = mark.to - from;
    const replacement = mark.atx ? "#".repeat(raised) : raised === 1 ? "=".repeat(end - start) : body.slice(start, end);
    body = body.slice(0, start) + replacement + body.slice(end);
  }
  return { from, to, body: `${body.trimEnd()}\n`, headings: inside.map(({ text }) => text).filter((text) => text !== "") };
}

/** What the command asks of the page: native to move the section, and a notice when there is none. */
export interface SectionMoveHost {
  move(text: string, section: MovedSection): Promise<readonly HeadingEdit[]>;
  notice(text: string): void;
}

let host: SectionMoveHost | undefined;

export function connectSectionMove(next: SectionMoveHost): void {
  host = next;
}

/**
 * Move Section to New Note… (M24.18): native asks, writes the new note and answers the open
 * note's edits, which land as one step ⌘Z takes back. A note that changed while native asked is
 * left as it is, and a reply native could not give says so.
 */
export const moveSection: Command = (view) => {
  if (view.state.readOnly || host === undefined) return false;
  const section = sectionToMove(view.state, view.state.selection.main.head);
  if (section === null) {
    host.notice("Put the caret in a section under a heading to move it.");
    return true;
  }
  const text = view.state.doc.toString();
  const on = host;
  void on.move(text, section).then(
    (edits) => {
      if (edits.length === 0 || view.state.doc.toString() !== text) return;
      view.dispatch({ changes: edits.map(({ from, to, insert }) => ({ from, to, insert })), userEvent: "input.move" });
    },
    () => on.notice("Margin could not move the section."),
  );
  return true;
};
