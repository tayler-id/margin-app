import { history, defaultKeymap, historyKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { EditorView, drawSelection, keymap } from "@codemirror/view";
import { connect } from "./bridge/client";
import type { NativeToWeb } from "./bridge/protocol";
import "./editor/editor.css";
import { highlighting, theme } from "./editor/theme";

function stateFor(text: string): EditorState {
  return EditorState.create({
    doc: text,
    extensions: [
      history(),
      drawSelection(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      markdown({ base: markdownLanguage }),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ spellcheck: "true", autocorrect: "on", autocapitalize: "sentences" }),
      theme,
      highlighting,
    ],
  });
}

const view = new EditorView({ state: stateFor(""), parent: document.body });

connect((message: NativeToWeb) => {
  switch (message.type) {
    case "openDocument":
      view.setState(stateFor(message.text));
      return null;
    default:
      throw new Error(`${message.type} is not handled yet`);
  }
});
