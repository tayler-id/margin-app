import { ensureSyntaxTree } from "@codemirror/language";
import type { ChangeSpec, EditorState } from "@codemirror/state";
import type { Command } from "@codemirror/view";

let notice: (text: string) => void = () => {};

/** Lets Promote Section and Demote Section say why they changed nothing. */
export function connectSectionLevels(host: { notice(text: string): void }): void {
  notice = host.notice;
}

const kind = /^(ATX|Setext)Heading([1-6])$/;

interface Heading {
  from: number;
  to: number;
  level: number;
  setext: boolean;
}

/** The note's headings outside quotes and lists, in order, or null when the parse cannot reach the note's end in time. */
function headingsOf(state: EditorState): Heading[] | null {
  const tree = ensureSyntaxTree(state, state.doc.length, 1000);
  if (tree === null) return null;
  const found: Heading[] = [];
  tree.iterate({
    enter: (node) => {
      const match = kind.exec(node.name);
      if (!match) return node.name === "Document";
      found.push({ from: node.from, to: node.to, level: Number(match[2]), setext: match[1] === "Setext" });
      return false;
    },
  });
  return found;
}

/**
 * The change that writes `heading` at `level`. A Setext heading keeps its underline's length at
 * levels 1 and 2, and becomes an ATX heading on one line at level 3 and below.
 */
function relevel(state: EditorState, heading: Heading, level: number): ChangeSpec {
  if (!heading.setext) {
    const marks = /^#+/.exec(state.sliceDoc(heading.from, heading.to))?.[0].length ?? 0;
    return { from: heading.from, to: heading.from + marks, insert: "#".repeat(level) };
  }
  const underline = state.doc.lineAt(heading.to);
  if (level <= 2) {
    const [, indent = "", marks = "---"] = /^(\s*)([=-]+)/.exec(underline.text) ?? [];
    const from = underline.from + indent.length;
    return { from, to: from + marks.length, insert: (level === 1 ? "=" : "-").repeat(marks.length) };
  }
  const text = state.sliceDoc(heading.from, underline.from).split("\n").map((line) => line.trim()).filter((line) => line !== "").join(" ");
  return { from: heading.from, to: heading.to, insert: `${"#".repeat(level)} ${text}` };
}

/**
 * Moves the caret's heading and every heading under it `step` levels (M24.46), in one undo step.
 * A level 1 heading is not promoted, and a section with a level 6 heading is not demoted.
 */
function shift(step: -1 | 1): Command {
  return ({ state, dispatch }) => {
    const headings = headingsOf(state);
    if (headings === null) {
      notice("Margin could not read the note's headings in time.");
      return true;
    }
    const head = state.selection.main.head;
    const index = headings.findLastIndex((heading) => heading.from <= head);
    const top = headings[index];
    if (top === undefined) {
      notice("Put the caret under a heading first.");
      return true;
    }
    const end = headings.findIndex((heading, at) => at > index && heading.level <= top.level);
    const section = headings.slice(index, end < 0 ? undefined : end);
    if (step < 0 && top.level === 1) {
      notice("The section's heading is level 1 already.");
      return true;
    }
    if (step > 0 && section.some((heading) => heading.level === 6)) {
      notice("A heading in the section is level 6 already.");
      return true;
    }
    dispatch(state.update({ changes: section.map((heading) => relevel(state, heading, heading.level + step)), userEvent: "input" }));
    return true;
  };
}

export const promoteSection: Command = shift(-1);
export const demoteSection: Command = shift(1);
