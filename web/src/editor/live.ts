import { isolateHistory } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { type EditorSelection, type EditorState, type Extension, type Range, RangeSet, RangeValue, StateEffect } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { edgeClicks } from "./edges";
import { findMatchLines, findMatches } from "./find";
import { remoteImagesOn } from "./inline-images";
import { hiddenMarks, type Mark, marksIn } from "./marks";
import { atomsOf, marksEverywhere } from "./without-marks";

/** A plain element drawn in place of a mark. A click on it places the caret as on text. */
class Drawn extends WidgetType {
  constructor(
    private readonly className: string,
    private readonly text = "",
  ) {
    super();
  }

  toDOM() {
    const node = document.createElement("span");
    node.className = this.className;
    node.textContent = this.text;
    return node;
  }

  override ignoreEvent() {
    return false;
  }
}

/** A task's checkbox. It finds its place when clicked, since text above can move it. */
class TaskBox extends WidgetType {
  constructor(private readonly checked: boolean) {
    super();
  }

  override eq(other: TaskBox) {
    return other.checked === this.checked;
  }

  toDOM(view: EditorView) {
    const box = document.createElement("span");
    box.className = "cm-task-box";
    box.setAttribute("role", "checkbox");
    box.setAttribute("aria-checked", String(this.checked));
    box.setAttribute("aria-label", "Task");
    box.addEventListener("mousedown", (event) => {
      // A secondary click, or a Control-click on a Mac, asks for the menu and changes nothing (M12b-P2-1).
      if (event.button !== 0 || event.ctrlKey) return;
      event.preventDefault();
      if (view.state.readOnly) return;
      const at = view.posAtDOM(box) + 1;
      view.dispatch({ changes: { from: at, to: at + 1, insert: this.checked ? " " : "x" }, annotations: isolateHistory.of("full") });
    });
    return box;
  }

  override ignoreEvent() {
    return true;
  }
}

const hidden = Decoration.replace({});
const bullet = Decoration.replace({ widget: new Drawn("cm-bullet", "•") });
const rule = Decoration.replace({ widget: new Drawn("cm-rule") });
const openTask = Decoration.replace({ widget: new TaskBox(false) });
const doneTask = Decoration.replace({ widget: new TaskBox(true) });
const number = Decoration.mark({ class: "cm-list-number" });
const quoteLine = Decoration.line({ class: "cm-quote-line" });
const doneLine = Decoration.line({ class: "cm-task-done" });

/** What takes a mark's place on a line away from the caret. */
function drawn({ from, to, kind }: Mark, state: EditorState): Range<Decoration>[] {
  const lineStart = state.doc.lineAt(from).from;
  switch (kind) {
    case "bullet":
      return [bullet.range(from, to)];
    case "number":
      return [number.range(from, to)];
    case "rule":
      return [rule.range(from, to)];
    case "quote":
      return [hidden.range(from, to), quoteLine.range(lineStart)];
    case "task":
      return state.doc.sliceString(from + 1, from + 2) === " " ? [openTask.range(from, to)] : [doneTask.range(from, to), doneLine.range(lineStart)];
    default:
      return [hidden.range(from, to)];
  }
}

/** macOS's default double-click interval. A later second click lands on text that has moved. */
const revealDelay = 500;

const release = StateEffect.define<null>();

const collect = (view: EditorView) => marksIn(syntaxTree(view.state), view.state.doc, view.visibleRanges, view.state.facet(remoteImagesOn));

const atom = new (class extends RangeValue {})();

class HiddenSyntax {
  decorations: DecorationSet;
  /** The ranges the caret steps over in one press, with Edit Without Marks on (M33.1). */
  atoms: RangeSet<RangeValue> = RangeSet.empty;
  private marks: readonly Mark[];
  /**
   * The selection whose lines stay shown while a click finishes. Showing the clicked line at once
   * moves its text, so a double-click or a drag would land on other words (spikes/live/README.md).
   */
  private held: EditorSelection | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  private readonly mouseUp = () => {
    if (!this.held) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.view.dispatch({ effects: release.of(null) }), revealDelay);
  };

  constructor(private readonly view: EditorView) {
    this.marks = collect(view);
    this.decorations = this.build(view.state);
    view.dom.ownerDocument.addEventListener("mouseup", this.mouseUp);
  }

  hold() {
    clearTimeout(this.timer);
    this.held ??= this.view.state.selection;
  }

  update(update: ViewUpdate) {
    const pointer = update.transactions.some((transaction) => transaction.isUserEvent("select.pointer"));
    const released = update.transactions.some((transaction) => transaction.effects.some((effect) => effect.is(release)));
    const held = this.held;
    if (released || update.docChanged || (update.selectionSet && !pointer)) {
      clearTimeout(this.timer);
      this.held = null;
    }
    const remark = update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state);
    if (remark) this.marks = collect(update.view);
    const reconfigured = update.startState.facet(marksEverywhere) !== update.state.facet(marksEverywhere);
    if (remark || reconfigured || held !== this.held || update.selectionSet || findMatches(update.startState) !== findMatches(update.state)) {
      this.decorations = this.build(update.state);
    }
  }

  destroy() {
    clearTimeout(this.timer);
    this.view.dom.ownerDocument.removeEventListener("mouseup", this.mouseUp);
  }

  private build(state: EditorState): DecorationSet {
    const everywhere = state.facet(marksEverywhere);
    const marks = hiddenMarks(this.marks, this.held ?? state.selection, state.doc, findMatchLines(state), everywhere);
    this.atoms = everywhere ? RangeSet.of(atomsOf(marks, state.doc).map(({ from, to }) => atom.range(from, to))) : RangeSet.empty;
    return Decoration.set(
      marks.flatMap((mark) => drawn(mark, state)),
      true,
    );
  }
}

/** Hides Markdown marks away from the caret, SPEC "Editor typography" U15. The document never changes. */
const hiding = ViewPlugin.fromClass(HiddenSyntax, {
  decorations: (plugin) => plugin.decorations,
  eventHandlers: {
    mousedown(_event, _view) {
      this.hold();
      return false;
    },
  },
});

/** The hidden marks, and a click at the edge of one landing outside it (M24.5), which only hidden marks need. */
export const hiddenSyntax: Extension = [hiding, edgeClicks, EditorView.atomicRanges.of((view) => view.plugin(hiding)?.atoms ?? RangeSet.empty)];
