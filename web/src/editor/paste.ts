import { syntaxTree } from "@codemirror/language";
import { EditorSelection, type EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { linkTarget } from "./format";

const code = new Set(["InlineCode", "FencedCode", "CodeBlock", "CodeText", "Link", "Image", "URL", "Autolink", "HTMLBlock", "HTMLTag"]);

/** Whether a position sits inside code, a link or HTML, where a pasted URL stays as it is. */
export function inCode(state: EditorState, pos: number, side: -1 | 1): boolean {
  for (let node: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(state).resolveInner(pos, side); node; node = node.parent) {
    if (code.has(node.name)) return true;
  }
  return false;
}

/**
 * Pasting a lone URL onto a selection makes a link with the selection as its text and puts the
 * caret after it. Anything else, a paste with no selection, and a paste into code or a link go
 * through as plain text. This replaces CodeMirror's own URL paste, which links a sentence that
 * starts with a URL and keeps a trailing newline inside the link.
 */
export const urlPaste = EditorView.domEventHandlers({
  paste(event, view) {
    const { state } = view;
    const { main } = state.selection;
    if (state.readOnly || main.empty || state.selection.ranges.length > 1) return false;
    const target = linkTarget(event.clipboardData?.getData("text/plain") ?? "");
    if (!target || inCode(state, main.from, 1) || inCode(state, main.to, -1)) return false;
    const label = state.sliceDoc(main.from, main.to);
    const insert = `[${label}](${target})`;
    view.dispatch({
      changes: { from: main.from, to: main.to, insert },
      selection: EditorSelection.cursor(main.from + insert.length),
      scrollIntoView: true,
      userEvent: "input.paste",
    });
    event.preventDefault();
    return true;
  },
});
