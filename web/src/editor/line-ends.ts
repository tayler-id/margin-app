import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState, type Extension, Facet, type Range, StateEffect, StateField } from "@codemirror/state";
import { type Command, Decoration, type DecorationSet, EditorView, getPanel, hoverTooltip, type Panel, showPanel, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { asWritten } from "./format-document";
import { type JumpRow, jumpListPanel } from "./list-panel";

/**
 * What a line's end does (M24.8). A hard break is what the parser reads as one: two or more spaces,
 * or a backslash, before a line's end inside a paragraph. A soft run is lines of one paragraph that
 * the preview joins. Spare spaces are two or more at a line's end that make no break.
 */
export type LineEnd =
  | { kind: "hard"; by: "spaces" | "backslash"; line: number; from: number; to: number }
  | { kind: "soft"; line: number; last: number; from: number; to: number }
  | { kind: "spare"; line: number; from: number; to: number };

/** Every such line end in the note: the hard breaks, then the soft runs, then the spare spaces, each in the note's order. */
export function lineEndsOf(state: EditorState): LineEnd[] {
  const { doc } = state;
  const hard = new Map<number, LineEnd>();
  const paragraphs: { first: number; last: number }[] = [];
  const written: { from: number; to: number }[] = [];
  (ensureSyntaxTree(state, doc.length, 1000) ?? syntaxTree(state)).iterate({
    enter: (node) => {
      // An indented code block's node starts after its first line's indent.
      if (asWritten.has(node.name)) written.push({ from: doc.lineAt(node.from).from, to: node.to });
      if (node.name === "Paragraph") paragraphs.push({ first: doc.lineAt(node.from).number, last: doc.lineAt(node.to).number });
      if (node.name === "HardBreak") {
        const line = doc.lineAt(node.from);
        hard.set(line.number, { kind: "hard", by: doc.sliceString(node.from, node.from + 1) === "\\" ? "backslash" : "spaces", line: line.number, from: node.from, to: line.to });
      }
    },
  });
  const soft: LineEnd[] = [];
  for (const { first, last } of paragraphs) {
    let start = first;
    for (let n = first; n <= last; n += 1) {
      if (n < last && !hard.has(n)) continue;
      if (n > start) soft.push({ kind: "soft", line: start, last: n, from: doc.line(start).to, to: doc.line(start).to });
      start = n + 1;
    }
  }
  const spare: LineEnd[] = [];
  let block = 0;
  for (let n = 1; n <= doc.lines; n += 1) {
    const line = doc.line(n);
    while ((written[block]?.to ?? Infinity) < line.from) block += 1;
    const spaces = /\S( {2,})$/.exec(line.text)?.[1];
    if (spaces === undefined || hard.has(n) || (written[block]?.from ?? Infinity) <= line.from) continue;
    spare.push({ kind: "spare", line: n, from: line.to - spaces.length, to: line.to });
  }
  return [...hard.values(), ...soft, ...spare];
}

/** What the tip over a hard break says. `everyReturnBreaks` is whether the note's flavor starts a new line at each Return. */
export function explainHard(by: "spaces" | "backslash", everyReturnBreaks: boolean): { word: string; title: string; why: string } {
  const [what, them, mark] = by === "spaces" ? ["Two or more spaces at a line's end make the break.", "them", "the spaces keep"] : ["The backslash at the line's end makes the break.", "it", "the backslash keeps"];
  const without = everyReturnBreaks ? `This note's flavor starts a new line at each Return anyway, and ${mark} the break in flavors that do not.` : `Without ${them} this line and the next join into one.`;
  return { word: "Hard break", title: "A new line starts after this one", why: `${what} ${without}` };
}

export interface BreakRow extends JumpRow {
  end: LineEnd;
}

/** The Line breaks list's rows, one for each line end `lineEndsOf` gives. */
export function breakRows(state: EditorState, everyReturnBreaks: boolean): BreakRow[] {
  return lineEndsOf(state).map((end) => {
    const text = state.doc.line(end.line).text.trim();
    if (end.kind === "hard") {
      const detail = end.by === "spaces" ? "The spaces at its end make a hard break. A new line starts after it." : "The backslash at its end makes a hard break. A new line starts after it.";
      return { end, lead: `Line ${end.line}`, text, detail, group: "Hard breaks" };
    }
    if (end.kind === "spare") {
      return { end, lead: `Line ${end.line}`, text, detail: "The spaces at its end make no break. A break needs another line of the same paragraph after it.", group: "Spaces that do nothing" };
    }
    const lines = end.last - end.line + 1;
    const detail = everyReturnBreaks ? `This note's flavor starts a new line at each Return. Other flavors join these ${lines} lines into one.` : `The preview joins these ${lines} lines into one.`;
    return { end, lead: `Lines ${end.line} to ${end.last}`, text, detail, group: "Soft breaks" };
  });
}

/** The list's last line, under its rows. */
export function ruleLine(everyReturnBreaks: boolean): string {
  return everyReturnBreaks ? "In this note's flavor each Return starts a new line." : "One Return alone starts no new line here. Two spaces or a backslash before it do, and a blank line starts a paragraph.";
}

/** Whether the open note's flavor starts a new line at each Return, asked when a tip or the list is drawn. */
const everyReturn = Facet.define<() => boolean, () => boolean>({ combine: (values) => () => values.some((ask) => ask()) });

class BreakMark extends WidgetType {
  override eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const mark = document.createElement("span");
    mark.className = "cm-break-mark";
    mark.textContent = "↵";
    mark.setAttribute("aria-label", "hard break");
    return mark;
  }
}

const mark = Decoration.widget({ widget: new BreakMark(), side: 1 });

/** A mark after the text of each line in view that ends in a hard break, which is how spaces that break are told from spaces that do not. */
function marksIn(view: EditorView): DecorationSet {
  const found: Range<Decoration>[] = [];
  const tree = syntaxTree(view.state);
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter: (node) => {
        if (node.name === "HardBreak") found.push(mark.range(view.state.doc.lineAt(node.from).to));
      },
    });
  }
  return Decoration.set(found);
}

const marks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = marksIn(view);
    }

    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) this.decorations = marksIn(update.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

function tipFor(by: "spaces" | "backslash", everyReturnBreaks: boolean): HTMLElement {
  const { word, title, why } = explainHard(by, everyReturnBreaks);
  const tip = document.createElement("div");
  tip.className = "cm-schema-tip cm-break-tip";
  const row = document.createElement("p");
  for (const [className, text] of [["cm-schema-word", word], ["cm-schema-title", title], ["cm-schema-why", why]] as const) {
    const part = document.createElement("span");
    part.className = className;
    part.textContent = text;
    row.append(part);
  }
  tip.append(row);
  return tip;
}

/** The explanation, over the mark and over the spaces or the backslash before it. */
const tips = hoverTooltip((view, pos) => {
  const line = view.state.doc.lineAt(pos);
  let from = -1;
  syntaxTree(view.state).iterate({
    from: line.from,
    to: line.to,
    enter: (node) => {
      // The break of the line before ends where this line starts, and is not this line's.
      if (node.name === "HardBreak" && node.from >= line.from) from = node.from;
    },
  });
  if (from < 0 || pos < from) return null;
  const by = view.state.doc.sliceString(from, from + 1) === "\\" ? "backslash" : "spaces";
  return { pos: from, end: line.to, above: true, create: () => ({ dom: tipFor(by, view.state.facet(everyReturn)()) }) };
});

const setOpen = StateEffect.define<boolean>();

const listOpen = StateField.define<boolean>({
  create: () => false,
  update(open, transaction) {
    for (const effect of transaction.effects) if (effect.is(setOpen)) open = effect.value;
    return open;
  },
  provide: (field) => showPanel.from(field, (open) => (open ? createList : null)),
});

/** The list above the editor. A jump selects the spaces or the backslash, which shows them, or puts the caret where the first two joined lines meet. */
function createList(view: EditorView): Panel {
  return jumpListPanel<BreakRow>(view, {
    placeholder: "Filter line breaks",
    label: "Line breaks",
    rows: (state) => breakRows(state, state.facet(everyReturn)()),
    none: "No paragraph here has a line break inside it, and no line ends in two spaces.",
    noMatch: "No matching lines",
    note: (state) => (lineEndsOf(state).length === 0 ? "" : ruleLine(state.facet(everyReturn)())),
    jump: ({ end }) => {
      view.dispatch({ selection: EditorSelection.range(end.from, end.to), effects: [setOpen.of(false), EditorView.scrollIntoView(end.from, { y: "center" })] });
      view.focus();
    },
    close: () => {
      view.dispatch({ effects: setOpen.of(false) });
      view.focus();
    },
  });
}

/** Line breaks, in the palette: opens the list of this note's line ends, or closes it when it is open. The palette gives the note its keys back. */
export const showLineBreaks: Command = (view) => {
  const open = view.state.field(listOpen);
  view.dispatch({ effects: setOpen.of(!open) });
  if (!open) getPanel(view, createList)?.dom.querySelector("input")?.focus();
  return true;
};

/** The marks, the tips and the list. */
export function lineEnds(everyReturnBreaks: () => boolean): Extension {
  return [everyReturn.of(everyReturnBreaks), marks, tips, listOpen];
}
