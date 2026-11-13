import { isolateHistory } from "@codemirror/commands";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { ChangeSpec, EditorState } from "@codemirror/state";
import type { Command, EditorView } from "@codemirror/view";

/** An image written `![alt](path "caption")`, with its alt text and caption as a reader sees them (M24.12). */
export interface ImageText {
  from: number;
  to: number;
  alt: string;
  caption: string;
}

/** The places an image's alt text and title are written at, which a change needs. */
interface Parts extends ImageText {
  altFrom: number;
  altTo: number;
  /** Where the path ends and where the closing bracket is. A title, when there is one, is between them. */
  pathTo: number;
  close: number;
}

/** A backslash before a punctuation mark gives the mark itself, as CommonMark reads it. */
export const unescaped = (text: string): string => text.replace(/\\([!-/:-@[-`{-~])/g, "$1");

function partsAt(state: EditorState): Parts | null {
  const { head } = state.selection.main;
  const line = state.doc.lineAt(head);
  const found: Parts[] = [];
  (ensureSyntaxTree(state, line.to, 200) ?? syntaxTree(state)).iterate({
    from: line.from,
    to: line.to,
    enter: (node) => {
      if (node.name !== "Image") return true;
      const marks = node.node.getChildren("LinkMark");
      const path = node.node.getChild("URL");
      const [open, shut] = marks;
      const close = marks.at(-1);
      // An image named by a reference has no path of its own, and an embed is no Image at all.
      if (!open || !shut || !close || !path) return false;
      const title = node.node.getChild("LinkTitle");
      found.push({
        from: node.from,
        to: node.to,
        alt: unescaped(state.sliceDoc(open.to, shut.from)),
        caption: title ? unescaped(state.sliceDoc(title.from + 1, title.to - 1)) : "",
        altFrom: open.to,
        altTo: shut.from,
        pathTo: path.to,
        close: close.from,
      });
      return false;
    },
  });
  return found.find((image) => image.from <= head && head <= image.to) ?? (found.length === 1 ? (found[0] ?? null) : null);
}

/** The image the caret is in, or the one image on the caret's line. */
export function imageAt(state: EditorState): ImageText | null {
  const parts = partsAt(state);
  return parts && { from: parts.from, to: parts.to, alt: parts.alt, caption: parts.caption };
}

/**
 * What gives the image at the caret a new alt text and caption. The alt text's brackets and the
 * caption's quotes are escaped, a caption is always written in double quotes, an empty one takes
 * the title away, and the path is not touched. `image` is what the sheet was opened on, and when the
 * note no longer has it there, nothing changes.
 */
export function imageChanges(state: EditorState, image: ImageText, alt: string, caption: string): ChangeSpec[] {
  const parts = partsAt(state);
  if (!parts || parts.from !== image.from) return [];
  const changes: ChangeSpec[] = [];
  if (alt !== parts.alt) changes.push({ from: parts.altFrom, to: parts.altTo, insert: alt.replace(/[\\[\]]/g, "\\$&") });
  if (caption !== parts.caption) {
    const title = caption.replace(/\s*\n\s*/g, " ").replace(/[\\"]/g, "\\$&");
    changes.push({ from: parts.pathTo, to: parts.close, insert: title === "" ? "" : ` "${title}"` });
  }
  return changes;
}

let notice: (text: string) => void = () => {};

/** Gives the command its way to tell the user that the caret is on no image. */
export function connectImageText(host: { notice(text: string): void }): void {
  notice = (text) => host.notice(text);
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Alt text and caption… (M24.12): a sheet with the two as fields, for the image the caret is in or
 * the one image on its line. Save, or Return in a field, writes both as one change. Esc and Cancel
 * write nothing.
 */
export const editImageText: Command = (view: EditorView) => {
  if (view.state.readOnly) return false;
  const image = imageAt(view.state);
  if (!image) {
    notice("Put the caret on an image that has a path.");
    return true;
  }
  const backdrop = element("div", "sheet-backdrop");
  const sheet = element("form", "sheet image-text-sheet");
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", "Alt text and caption");
  const header = element("header", "");
  header.append(element("h2", "", "Alt text and caption"));
  const field = (label: string, hint: string, value: string): HTMLInputElement => {
    const row = element("label", "image-text-row");
    const input = element("input", "");
    input.value = value;
    input.setAttribute("aria-label", label);
    row.append(element("span", "image-text-label", label), input, element("span", "image-text-hint", hint));
    body.append(row);
    return input;
  };
  const body = element("div", "image-text-body");
  const alt = field("Alt text", "What the image shows, for a reader who cannot see it.", image.alt);
  const caption = field("Caption", "Drawn under the image.", image.caption);
  const cancel = element("button", "sheet-done", "Cancel");
  cancel.type = "button";
  const save = element("button", "sheet-done", "Save");
  const footer = element("footer", "image-text-footer");
  footer.append(cancel, save);
  sheet.append(header, body, footer);
  backdrop.append(sheet);

  const finish = (): void => {
    window.removeEventListener("keydown", onKey, true);
    backdrop.remove();
    view.focus();
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    finish();
  };
  cancel.addEventListener("click", finish);
  sheet.addEventListener("submit", (event) => {
    event.preventDefault();
    // The sheet is modal, but an outside edit can still be loaded under it. Then the image may be gone, and nothing is written.
    const changes = imageChanges(view.state, image, alt.value, caption.value);
    finish();
    // Typing just before or just after is its own undo step, which CodeMirror would otherwise join to this one.
    view.dispatch({ changes, annotations: isolateHistory.of("full") });
  });
  window.addEventListener("keydown", onKey, true);
  document.body.append(backdrop);
  alt.focus();
  alt.select();
  return true;
};
