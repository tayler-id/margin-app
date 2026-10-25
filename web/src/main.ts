import { history, defaultKeymap, historyKeymap } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView, drawSelection, keymap } from "@codemirror/view";
import { connect, post } from "./bridge/client";
import type { NativeToWeb } from "./bridge/protocol";
import { SaveScheduler } from "./editor/autosave";
import "./editor/editor.css";
import { highlighting, theme } from "./editor/theme";

/** The open note. Versions count edits since it opened; native refuses a version it already wrote. */
let current = { id: "", version: 0, savedVersion: 0 };

function saveNow(): void {
  if (current.id === "" || current.version === current.savedVersion) return;
  void post({ type: "save", id: current.id, version: current.version, text: view.state.doc.toString() });
  current.savedVersion = current.version;
}

const scheduler = new SaveScheduler(saveNow);

const countEdits = EditorView.updateListener.of((update) => {
  if (!update.docChanged) return;
  current.version += 1;
  scheduler.change();
});

function stateFor(text: string, selection?: { anchor: number; head: number }, readOnly = false): EditorState {
  const clamp = (n: number) => Math.min(Math.max(n, 0), text.length);
  return EditorState.create({
    doc: text,
    ...(selection ? { selection: EditorSelection.single(clamp(selection.anchor), clamp(selection.head)) } : {}),
    extensions: [
      history(),
      drawSelection(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      markdown({ base: markdownLanguage }),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ spellcheck: "true", autocorrect: "on", autocapitalize: "sentences" }),
      theme,
      highlighting,
      countEdits,
      EditorState.readOnly.of(readOnly),
      EditorView.editable.of(!readOnly),
    ],
  });
}

const view = new EditorView({ state: stateFor(""), parent: document.body });
const banner = document.createElement("div");
banner.className = "banner";
banner.setAttribute("role", "status");

function showBanner(reason: string | undefined): void {
  if (reason === undefined) {
    banner.remove();
    return;
  }
  banner.textContent = reason;
  document.body.prepend(banner);
}

connect((message: NativeToWeb) => {
  switch (message.type) {
    case "openDocument":
      scheduler.cancel();
      current = { id: message.id, version: 0, savedVersion: 0 };
      view.setState(stateFor(message.text, message.selection, message.readOnly !== undefined));
      showBanner(message.readOnly);
      view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: "center" }) });
      return null;
    case "flush": {
      scheduler.cancel();
      if (current.id === "" || current.version === current.savedVersion) return null;
      current.savedVersion = current.version;
      return { id: current.id, version: current.version, text: view.state.doc.toString() };
    }
    default:
      throw new Error(`${message.type} is not handled yet`);
  }
});
