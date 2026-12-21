// @vitest-environment happy-dom
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, expect, test } from "vitest";
import { plainTypingInCode } from "./code-typing";
import { editorLanguage } from "./syntax";

// Issue #6: macOS capitalized a code block line's first letter, so table: became Table: and the
// abbreviation did not expand. With the caret in code, the editor asks for no capitals and no
// corrections, and prose keeps what the note's own attributes ask for.

afterEach(() => {
  document.body.innerHTML = "";
});

const note = "Words here\n\n```sql\ntable:users\n```\n\nSome `code` too";

function view(at: number): EditorView {
  const state = EditorState.create({
    doc: note,
    selection: { anchor: at },
    extensions: [editorLanguage("all"), EditorView.contentAttributes.of({ autocorrect: "on", autocapitalize: "sentences" }), plainTypingInCode],
  });
  ensureSyntaxTree(state, note.length, 5000);
  return new EditorView({ state, parent: document.body });
}

const typing = (editor: EditorView) => [editor.contentDOM.getAttribute("autocapitalize"), editor.contentDOM.getAttribute("autocorrect")];

test("in a code block and a code span the editor asks macOS for no capitals and no corrections, and in prose it asks as before", () => {
  const editor = view(3);
  expect(typing(editor)).toEqual(["sentences", "on"]);
  editor.dispatch({ selection: { anchor: note.indexOf("users") } });
  expect(typing(editor)).toEqual(["off", "off"]);
  editor.dispatch({ selection: { anchor: note.indexOf("table:") } });
  expect(typing(editor)).toEqual(["off", "off"]);
  editor.dispatch({ selection: { anchor: note.indexOf("code") + 2 } });
  expect(typing(editor)).toEqual(["off", "off"]);
  editor.dispatch({ selection: { anchor: note.indexOf("Some") + 2 } });
  expect(typing(editor)).toEqual(["sentences", "on"]);
});
