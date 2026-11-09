import { type EditorState, type Extension, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { drawBase } from "../bases/view";
import { fencedBlocks } from "../schema/blocks";

class BaseWidget extends WidgetType {
  constructor(private readonly yaml: string) {
    super();
  }

  override eq(other: BaseWidget): boolean {
    return other.yaml === this.yaml;
  }

  toDOM(): HTMLElement {
    const container = document.createElement("div");
    drawBase(container, this.yaml);
    return container;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

let wholeNote = false;

/** Whether the note opening next is a `.base` file, which is one base from its first line to its last. */
export function setWholeBase(isBase: boolean): void {
  wholeNote = isBase;
}

function decorationsOf(state: EditorState): DecorationSet {
  const text = state.doc.toString();
  if (wholeNote) return Decoration.set([Decoration.widget({ widget: new BaseWidget(text), block: true, side: 1 }).range(text.length)]);
  return Decoration.set(
    fencedBlocks(text, "base").map(({ from, to }) => {
      // Under the closing fence, or at the end of a note whose block never closes.
      const end = state.doc.lineAt(Math.min(to, text.length)).to;
      return Decoration.widget({ widget: new BaseWidget(text.slice(from, to)), block: true, side: 1 }).range(end);
    }),
  );
}

const refresh = StateEffect.define<DecorationSet>();

const basesField = StateField.define<DecorationSet>({
  create: decorationsOf,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(refresh)) return effect.value;
    return transaction.docChanged ? value.map(transaction.changes) : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** Draws each base again 300 ms after typing stops, so a keystroke never waits on a scan of the note. */
const refresher = ViewPlugin.fromClass(
  class {
    private timer = 0;

    update(update: ViewUpdate): void {
      if (!update.docChanged) return;
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => update.view.dispatch({ effects: refresh.of(decorationsOf(update.view.state)) }), 300);
    }

    destroy(): void {
      clearTimeout(this.timer);
    }
  },
);

export const baseViews: Extension = [basesField, refresher];
