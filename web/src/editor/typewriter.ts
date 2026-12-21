import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

const centring = {};

/**
 * Typewriter scrolling (M17.2): wherever the editor would scroll to the caret, it puts the caret's
 * line at the middle instead. Typing, deleting, the arrow keys and undo ask for that scroll. A click
 * and a drag do not, so the text holds still under the pointer, and neither does a change that
 * comes from outside the editor.
 *
 * It answers the scroll itself. A centring effect added to the same transaction is clipped to the
 * note as it was before the change, which left the caret a line low after Enter at the end. The
 * editor asks while it is still updating, when the layout cannot be read, so the caret is measured
 * in the pass that follows, before the next frame is drawn.
 */
export const typewriter: Extension = EditorView.scrollHandler.of((view) => {
  view.requestMeasure({
    key: centring,
    read: (measured) => {
      const { head, anchor, assoc } = measured.state.selection.main;
      return { caret: measured.coordsAtPos(head, assoc || (head > anchor ? -1 : 1)), scroller: measured.scrollDOM.getBoundingClientRect() };
    },
    write: ({ caret, scroller }, measured) => {
      if (caret !== null) measured.scrollDOM.scrollTop += (caret.top + caret.bottom) / 2 - (scroller.top + scroller.bottom) / 2;
    },
  });
  return true;
});
