import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { Command } from "@codemirror/view";
import { below } from "../ai/landing";
import { endProposal, growProposal, openProposal } from "../ai/proposal";
import { takeRun } from "../ai/run";
import type { TextRecognized } from "../bridge/protocol";

// M41.6: Recognize Text reads the image at the caret, or a PDF the caret's line links, on this Mac.

/** The file a link at the caret names, by the path it is written with, and where on the line it is. */
export interface RecognizeTarget {
  path: string;
  at: number;
}

/** A destination with a scheme, such as https:, names no file in the notes folder. */
const remote = /^[a-z][a-z0-9+.-]*:/i;

/**
 * The image the caret is in, or else the first image on the caret's line, or else the first link
 * there to a PDF, by the path as the link writes it, angle brackets taken off. A destination with
 * a scheme names nothing, since Recognize Text reads files in the notes folder.
 */
export function recognizeTarget(state: EditorState): RecognizeTarget | null {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const images: { from: number; to: number; path: string }[] = [];
  const pdfs: string[] = [];
  (ensureSyntaxTree(state, line.to, 200) ?? syntaxTree(state)).iterate({
    from: line.from,
    to: line.to,
    enter: (node) => {
      if (node.name !== "Image" && node.name !== "Link") return true;
      const url = node.node.getChild("URL");
      if (url === null) return false;
      const path = state.sliceDoc(url.from, url.to).replace(/^<(.*)>$/, "$1");
      if (path === "" || remote.test(path)) return false;
      if (node.name === "Image") images.push({ from: node.from, to: node.to, path });
      else if (/\.pdf$/i.test(path.replace(/[#?].*$/, ""))) pdfs.push(path);
      return false;
    },
  });
  const path = (images.find((image) => image.from <= head && head <= image.to) ?? images[0])?.path ?? pdfs[0];
  return path === undefined ? null : { path, at: head };
}

/** What the command asks of native and the page. */
export interface RecognizeHost {
  read(path: string): Promise<TextRecognized>;
  notice(text: string): void;
}

let host: RecognizeHost | undefined;

export function connectRecognize(next: RecognizeHost): void {
  host = next;
}

/**
 * Recognize Text: native reads the file on this Mac, and its text lands below the caret's line as a
 * proposal, so the note changes only on Accept. It needs no AI setting.
 */
export const recognizeText: Command = (view) => {
  const current = host;
  if (current === undefined) return false;
  if (view.state.readOnly) {
    current.notice("This note is read-only, so Margin left it alone.");
    return true;
  }
  const target = recognizeTarget(view.state);
  if (target === null) {
    current.notice("Put the caret on an image, or on a line that links a PDF.");
    return true;
  }
  current.notice(`Reading the text in ${decodeURIComponent(target.path.split("/").pop() ?? target.path)}.`);
  void current.read(target.path).then(
    (read) => {
      if ("problem" in read) return current.notice(read.problem);
      const run = takeRun();
      const at = Math.min(target.at, view.state.doc.length);
      // The text is the file's own, so no detail in it is flagged as one a model made up.
      view.dispatch({ effects: [openProposal.of({ run, ...below(view.state.doc.toString(), at), flagsOf: () => [] }), growProposal.of({ run, text: read.markdown }), endProposal.of({ run, finish: { kind: "done" } })] });
    },
    () => current.notice("Margin could not read that file."),
  );
  return true;
};
