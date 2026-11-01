import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState, Prec, StateEffect, StateField } from "@codemirror/state";
import { EditorView, getPanel, keymap, type Panel, showPanel, type ViewUpdate } from "@codemirror/view";
import { findAll } from "./highlight";

export interface Heading {
  level: number;
  text: string;
  /** Where the heading's text ends, before any closing marks, which is where a jump puts the caret. */
  end: number;
}

/** The note's ATX and setext headings in order, with their text stripped of marks. */
export function headingsOf(state: EditorState): Heading[] {
  const tree = ensureSyntaxTree(state, state.doc.length, 500) ?? syntaxTree(state);
  const headings: Heading[] = [];
  tree.iterate({
    enter(node) {
      const atx = /^ATXHeading([1-6])$/.exec(node.name);
      const setext = /^SetextHeading([12])$/.exec(node.name);
      if (!atx && !setext) return true;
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
      const text = raw.trim();
      if (text !== "") headings.push({ level: Number((atx ?? setext)?.[1]), text, end: from + raw.trimEnd().length });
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

function closeOutline(view: EditorView): boolean {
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

let outlines = 0;

/**
 * The outline above the editor: a filter and the note's headings, indented by level. Typing
 * filters the headings, ignoring case and diacritics, the arrow keys choose one, and Enter or a
 * click puts the caret at the end of its text. Esc closes the outline and leaves the caret where it was.
 */
function createOutline(view: EditorView): Panel {
  outlines += 1;
  const listId = `cm-outline-list-${outlines}`;
  let headings = headingsOf(view.state);
  let shown = headings;
  let chosen = 0;

  const filter = document.createElement("input");
  filter.type = "text";
  filter.placeholder = "Jump to heading";
  filter.spellcheck = false;
  filter.setAttribute("role", "combobox");
  filter.setAttribute("aria-label", "Jump to heading");
  filter.setAttribute("aria-controls", listId);
  filter.setAttribute("aria-expanded", "true");
  const list = document.createElement("ul");
  list.id = listId;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Headings");
  const empty = document.createElement("div");
  empty.className = "cm-outline-empty";
  const dom = document.createElement("div");
  dom.className = "cm-outline";
  dom.append(filter, list, empty);

  const jump = (heading: Heading | undefined) => {
    if (!heading) return;
    view.dispatch({
      selection: EditorSelection.cursor(heading.end),
      effects: [showOutline.of(false), EditorView.scrollIntoView(heading.end, { y: "start", yMargin: 24 })],
    });
    view.focus();
  };

  const render = () => {
    list.replaceChildren(
      ...shown.map((heading, index) => {
        const item = document.createElement("li");
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", String(index === chosen));
        item.dataset.level = String(heading.level);
        item.style.paddingLeft = `${8 + (heading.level - 1) * 14}px`;
        item.textContent = heading.text;
        item.addEventListener("mousedown", (event) => event.preventDefault());
        item.addEventListener("click", () => jump(heading));
        return item;
      }),
    );
    empty.textContent = headings.length === 0 ? "No headings" : shown.length === 0 ? "No matching headings" : "";
    empty.hidden = shown.length > 0;
    list.children[chosen]?.scrollIntoView({ block: "nearest" });
  };

  const refilter = () => {
    const query = filter.value;
    shown = query === "" ? headings : headings.filter((heading) => findAll(heading.text, query).length > 0);
    chosen = Math.min(chosen, Math.max(shown.length - 1, 0));
    render();
  };

  filter.addEventListener("input", () => {
    chosen = 0;
    refilter();
  });
  filter.addEventListener("keydown", (event) => {
    let handled = true;
    if (event.key === "ArrowDown") chosen = Math.min(chosen + 1, shown.length - 1);
    else if (event.key === "ArrowUp") chosen = Math.max(chosen - 1, 0);
    else if (event.key === "Enter") jump(shown[chosen]);
    else if (event.key === "Escape") closeOutline(view);
    else handled = false;
    if (!handled) return;
    event.preventDefault();
    if (event.key.startsWith("Arrow")) render();
  });
  render();

  return {
    dom,
    top: true,
    update(update: ViewUpdate) {
      if (!update.docChanged) return;
      headings = headingsOf(update.state);
      refilter();
    },
  };
}

export const outlineInNote = [outlineOpen, Prec.high(keymap.of([{ key: "Mod-Shift-o", run: openOutline, preventDefault: true }, { key: "Escape", run: closeOutline }]))];
