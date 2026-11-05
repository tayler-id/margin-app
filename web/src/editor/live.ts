import { syntaxTree } from "@codemirror/language";
import { type EditorSelection, type EditorState, StateEffect } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { findMatchLines, findMatches } from "./find";
import { hiddenMarks, type Mark, marksIn } from "./marks";

const hidden = Decoration.replace({});

/** macOS's default double-click interval. A later second click lands on text that has moved. */
const revealDelay = 500;

const release = StateEffect.define<null>();

const collect = (view: EditorView) => marksIn(syntaxTree(view.state), view.state.doc, view.visibleRanges);

class HiddenSyntax {
  decorations: DecorationSet;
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
    if (remark || held !== this.held || update.selectionSet || findMatches(update.startState) !== findMatches(update.state)) {
      this.decorations = this.build(update.state);
    }
  }

  destroy() {
    clearTimeout(this.timer);
    this.view.dom.ownerDocument.removeEventListener("mouseup", this.mouseUp);
  }

  private build(state: EditorState): DecorationSet {
    const marks = hiddenMarks(this.marks, this.held ?? state.selection, state.doc, findMatchLines(state));
    return Decoration.set(
      marks.map(({ from, to }) => hidden.range(from, to)),
      true,
    );
  }
}

/** Hides Markdown marks away from the caret, SPEC "Editor typography" U15. The document never changes. */
export const hiddenSyntax = ViewPlugin.fromClass(HiddenSyntax, {
  decorations: (plugin) => plugin.decorations,
  eventHandlers: {
    mousedown(_event, _view) {
      this.hold();
      return false;
    },
  },
});
