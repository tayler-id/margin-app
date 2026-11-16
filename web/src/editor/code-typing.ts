import { Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { inCode } from "./paste";

/**
 * With the caret in a code block or a code span, the editor asks macOS for no capitals and no
 * corrections, so `table:` stays `table:` and SQL keeps its words (issue #6). CodeMirror lets the
 * source with the highest precedence decide an attribute, so this one is high.
 */
export const plainTypingInCode = Prec.high(
  EditorView.contentAttributes.compute(["selection", "doc"], (state) =>
    inCode(state, state.selection.main.head, -1) ? { autocorrect: "off", autocapitalize: "off" } : {},
  ),
);
