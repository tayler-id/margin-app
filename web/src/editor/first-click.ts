import { EditorView } from "@codemirror/view";

type Click = Pick<MouseEvent, "button" | "shiftKey" | "metaKey" | "altKey" | "ctrlKey" | "clientY">;
type View = Pick<EditorView, "hasFocus" | "documentTop" | "scrollDOM" | "state" | "viewportLineBlocks" | "lineBlockAt" | "lineBlockAtHeight">;

/**
 * Where the caret should go before `click` gives the editor focus, or null to leave it. A shift or
 * ⌘ click uses the caret, so it stays. The line avoids the clicked one and prefers one below it,
 * since a caret brings a line's hidden marks back, and marks that moved the clicked text would move
 * where the click lands.
 */
export function caretBeforeFocus(view: View, click: Click): number | null {
  if (view.hasFocus || click.button !== 0 || click.shiftKey || click.metaKey || click.altKey || click.ctrlKey) return null;
  const frame = view.scrollDOM.getBoundingClientRect();
  const [top, bottom] = [frame.top - view.documentTop, frame.bottom - view.documentTop];
  const shown = (block: { top: number; bottom: number }) => block.top >= top && block.bottom <= bottom;
  if (shown(view.lineBlockAt(view.state.selection.main.head))) return null;
  const clicked = view.lineBlockAtHeight(click.clientY - view.documentTop);
  // A press on the selection may start a drag of its text, which a caret moved first would end (M13-P3-1).
  const { from, to, empty } = view.state.selection.main;
  if (!empty && clicked.from <= to && clicked.to >= from) return null;
  return [...view.viewportLineBlocks].reverse().find((block) => shown(block) && block.from !== clicked.from)?.from ?? null;
}

/**
 * WebKit scrolls to the caret when the editor takes focus. In a note opened and then scrolled the
 * caret is off screen, so the first click moved the text a line under the pointer. Moving the caret
 * to a line in view first leaves WebKit nothing to reveal, and the click then places it as usual.
 */
export const steadyFirstClick = EditorView.domEventHandlers({
  mousedown(event, view) {
    const anchor = caretBeforeFocus(view, event);
    if (anchor !== null) view.dispatch({ selection: { anchor } });
    return false;
  },
});
