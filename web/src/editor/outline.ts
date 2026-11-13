import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState, StateEffect, StateField } from "@codemirror/state";
import { EditorView, getPanel, type Panel, showPanel } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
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
  return jumpListPanel<Heading>(view, {
    placeholder: "Jump to heading",
    label: "Headings",
    rows: headingsOf,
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
