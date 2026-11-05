// Throwaway. Compares two rules for showing hidden Markdown marks: the caret's whole line, or only
// the span the caret touches. M12b.3 reads the numbers, then M12b.4 builds the winner properly.
import { syntaxTree } from "@codemirror/language";
import { Compartment, EditorState, type Range } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, drawSelection } from "@codemirror/view";
import "../../web/src/editor/editor.css";
import { headingLines } from "../../web/src/editor/headings";
import { sourceMarks } from "../../web/src/editor/source-marks";
import { highlighting, theme } from "../../web/src/editor/theme";
import { editorLanguage } from "../../web/src/editor/syntax";

type Mode = "line" | "span";
interface Mark {
  from: number;
  to: number;
  spanFrom: number;
  spanTo: number;
}

const spans = new Set(["Emphasis", "StrongEmphasis", "Strikethrough", "InlineCode", "Link"]);
const hidden = Decoration.replace({});
let mode: Mode = new URLSearchParams(location.search).get("mode") === "span" ? "span" : "line";

function marksIn(state: EditorState, from: number, to: number): Mark[] {
  const marks: Mark[] = [];
  syntaxTree(state).iterate({
    from,
    to,
    enter: (node) => {
      const parent = node.node.parent;
      if (!parent) return;
      if (node.name === "HeaderMark" && parent.name.startsWith("ATXHeading")) {
        const line = state.doc.lineAt(node.from);
        const end = Math.min(line.to, node.to + 1);
        if (node.from === line.from && end < line.to) marks.push({ from: node.from, to: end, spanFrom: parent.from, spanTo: parent.to });
      } else if (["EmphasisMark", "StrikethroughMark", "CodeMark", "LinkMark", "URL", "LinkTitle"].includes(node.name) && spans.has(parent.name)) {
        marks.push({ from: node.from, to: node.to, spanFrom: parent.from, spanTo: parent.to });
      }
    },
  });
  return marks;
}

function shown(mark: Mark, state: EditorState): boolean {
  return state.selection.ranges.some(({ head, anchor }) =>
    [head, anchor].some((at) => (mode === "line" ? state.doc.lineAt(at).number === state.doc.lineAt(mark.from).number : at >= mark.spanFrom && at <= mark.spanTo)),
  );
}

function decorate(view: EditorView): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    for (const mark of marksIn(view.state, from, to)) {
      if (!shown(mark, view.state) && mark.to > mark.from) ranges.push(hidden.range(mark.from, mark.to));
    }
  }
  return Decoration.set(ranges, true);
}

const hideMarks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = decorate(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
        this.decorations = decorate(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

const language = new Compartment();
const root = document.querySelector("#root");
if (!root) throw new Error("no #root");
const view = new EditorView({
  parent: root,
  state: EditorState.create({
    doc: "",
    extensions: [drawSelection(), language.of(editorLanguage("all")), EditorView.lineWrapping, theme, highlighting, headingLines, sourceMarks, hideMarks],
  }),
});

function setMode(next: Mode): void {
  mode = next;
  view.dispatch({ selection: view.state.selection });
}

const select = document.querySelector<HTMLSelectElement>("#mode");
if (!select) throw new Error("no #mode");
select.value = mode;
select.addEventListener("change", () => setMode(select.value === "span" ? "span" : "line"));

/** Letters inside emphasis, links and headings, every `step`th one, as document positions. */
function targets(count: number): number[] {
  const letters: number[] = [];
  const { state } = view;
  const skip = marksIn(state, 0, state.doc.length);
  syntaxTree(state).iterate({
    enter: (node) => {
      if (!spans.has(node.name) && !node.name.startsWith("ATXHeading")) return;
      for (let at = node.from; at < node.to; at += 1) {
        const inMark = skip.some((mark) => at >= mark.from && at < mark.to);
        if (!inMark && /\p{L}/u.test(state.doc.sliceString(at, at + 1))) letters.push(at);
      }
      return false;
    },
  });
  const step = Math.max(1, Math.floor(letters.length / count));
  return letters.filter((_, index) => index % step === 0).slice(0, count);
}

Object.assign(window, {
  spike: {
    view,
    setMode,
    targets,
    open(text: string) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    },
    park() {
      view.dispatch({ selection: { anchor: view.state.doc.length } });
    },
    head: () => view.state.selection.main.head,
    startOfLine(number: number) {
      const line = view.state.doc.line(number);
      view.focus();
      view.dispatch({ selection: { anchor: line.from } });
      return { from: line.from, to: line.to };
    },
    lineAt: (at: number) => view.state.doc.lineAt(at).number,
    box(at: number) {
      const start = view.coordsAtPos(at, 1);
      const end = view.coordsAtPos(at + 1, -1);
      if (!start || !end) throw new Error(`no coordinates at ${at}`);
      return { left: start.left, right: end.right, top: start.top, bottom: start.bottom };
    },
    under: (x: number, y: number) => view.posAtCoords({ x, y }),
  },
});
