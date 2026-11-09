import { type Extension, StateEffect, StateField, type Text } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { drawBase } from "../bases/view";
import { fencedBlocks } from "../schema/blocks";
import { frontMatterEnd } from "../flavors/front-matter";

class BaseWidget extends WidgetType {
  /** `front` is the note's front matter, so a change to the open note's own row draws the view again. */
  constructor(
    private readonly yaml: string,
    private readonly front: string,
  ) {
    super();
  }

  override eq(other: BaseWidget): boolean {
    return other.yaml === this.yaml && other.front === this.front;
  }

  toDOM(): HTMLElement {
    const container = document.createElement("div");
    drawBase(container, this.yaml);
    return container;
  }

  override updateDOM(dom: HTMLElement): boolean {
    drawBase(dom, this.yaml);
    return true;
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

function decorationsOf(doc: Text): DecorationSet {
  const text = doc.toString();
  if (wholeNote) return Decoration.set([Decoration.widget({ widget: new BaseWidget(text, ""), block: true, side: 1 }).range(text.length)]);
  const front = text.slice(0, frontMatterEnd(text));
  return Decoration.set(
    fencedBlocks(text, "base").map(({ from, to }) => {
      // Under the closing fence, or at the end of a note whose block never closes.
      const end = doc.lineAt(Math.min(to, text.length)).to;
      return Decoration.widget({ widget: new BaseWidget(text.slice(from, to), front), block: true, side: 1 }).range(end);
    }),
  );
}

const refresh = StateEffect.define<DecorationSet>();

const basesField = StateField.define<DecorationSet>({
  create: (state) => decorationsOf(state.doc),
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(refresh)) return effect.value;
    if (!transaction.docChanged) return value;
    // A cell or the Properties sheet redraws the view at once, and the table it draws records the
    // front matter it showed, so an Undo inside the 300 ms that follows still draws again.
    return transaction.isUserEvent("input.properties") ? decorationsOf(transaction.newDoc) : value.map(transaction.changes);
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
      this.timer = window.setTimeout(() => update.view.dispatch({ effects: refresh.of(decorationsOf(update.view.state.doc)) }), 300);
    }

    destroy(): void {
      clearTimeout(this.timer);
    }
  },
);

export const baseViews: Extension = [basesField, refresher];
