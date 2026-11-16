import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/** Characters a Markdown link destination cannot hold as they are. */
const unsafe: Record<string, string> = { " ": "%20", "%": "%25", "(": "%28", ")": "%29", "<": "%3C", ">": "%3E" };

/**
 * The link from the note `noteId` to `path`, both relative to the notes root, so a note in
 * `Journal/` reaches `attachments/a.png` as `../attachments/a.png`. Spaces and the other
 * characters a link destination cannot hold are percent-encoded.
 */
export function relativeLink(noteId: string, path: string): string {
  const from = noteId.split("/").slice(0, -1);
  const to = path.split("/");
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared += 1;
  return [...from.slice(shared).map(() => ".."), ...to.slice(shared)].map((part) => part.replace(/[ %()<>]/g, (c) => unsafe[c] ?? c)).join("/");
}

function imageFiles(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files = [...data.items].filter((item) => item.kind === "file" && item.type.startsWith("image/")).map((item) => item.getAsFile());
  const found = files.filter((file): file is File => file !== null);
  return found.length > 0 ? found : [...data.files].filter((file) => file.type.startsWith("image/"));
}

function base64Of(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error ?? new Error("the image could not be read"));
    reader.readAsDataURL(file);
  });
}

export interface ImageHandlers {
  /** The open note's id. */
  noteId(): string;
  /** Changes whenever a note opens, so an image written for an earlier opening is dropped. */
  opening(): unknown;
  /** Asks native to write the image and answers with its path from the notes root. */
  write(image: { mime: string; base64: string }): Promise<{ relativePath: string }>;
  fail(reason: string): void;
}

/**
 * Pasting or dropping an image sends it to native, which writes it into the attachments folder,
 * and inserts a relative image link where it was pasted or dropped. An image on the clipboard wins
 * over the text that came with it. The spot is mapped through anything typed while native writes,
 * and the caret moves past the link when it was still at the spot.
 */
/** Native writes no larger image, the size the export inlines, so a larger one never crosses the bridge as a string (M10-P3-5). */
const largestImage = 20_000_000;

export function imageInput(handlers: ImageHandlers) {
  const waiting = new Set<{ from: number; to: number }>();

  /** Writes the images, then puts their links over `from` to `to`, which stays as it was if native refuses. */
  async function insert(view: EditorView, files: File[], from: number, to = from): Promise<void> {
    if (files.some((file) => file.size > largestImage)) return handlers.fail("Margin pastes images up to 20 MB.");
    const spot = { from, to };
    waiting.add(spot);
    const opening = handlers.opening();
    const note = handlers.noteId();
    try {
      const links: string[] = [];
      for (const file of files) {
        const { relativePath } = await handlers.write({ mime: file.type, base64: await base64Of(file) });
        links.push(`![](${relativeLink(note, relativePath)})`);
      }
      if (handlers.opening() !== opening) return;
      const text = links.join("\n");
      const main = view.state.selection.main;
      view.dispatch({
        changes: { from: spot.from, to: spot.to, insert: text },
        ...(main.from === spot.from && main.to === spot.to ? { selection: EditorSelection.cursor(spot.from + text.length) } : {}),
        scrollIntoView: true,
        userEvent: "input.paste",
      });
    } catch (error) {
      handlers.fail(error instanceof Error ? error.message : String(error));
    } finally {
      waiting.delete(spot);
    }
  }

  return [
    EditorView.updateListener.of((update) => {
      if (!update.docChanged) return;
      for (const spot of waiting) {
        // An edit inside the selection means it no longer stands, so the links go where it began.
        // Text typed at either end of it stays outside the part the links replace.
        let edited = false;
        update.changes.iterChangedRanges((fromA, toA) => {
          if (toA > fromA ? fromA < spot.to && toA > spot.from : fromA > spot.from && fromA < spot.to) edited = true;
        });
        if (spot.from === spot.to || edited) {
          spot.from = spot.to = update.changes.mapPos(spot.from, -1);
        } else {
          spot.from = update.changes.mapPos(spot.from, 1);
          spot.to = update.changes.mapPos(spot.to, -1);
        }
      }
    }),
    EditorView.domEventHandlers({
      paste(event, view) {
        const files = imageFiles(event.clipboardData);
        if (files.length === 0) return false;
        event.preventDefault();
        if (view.state.readOnly) return true;
        const { from, to } = view.state.selection.main;
        void insert(view, files, from, to);
        return true;
      },
      drop(event, view) {
        const files = imageFiles(event.dataTransfer);
        if (files.length === 0) return false;
        event.preventDefault();
        if (view.state.readOnly) return true;
        void insert(view, files, view.posAtCoords({ x: event.clientX, y: event.clientY }, false));
        return true;
      },
    }),
  ];
}
