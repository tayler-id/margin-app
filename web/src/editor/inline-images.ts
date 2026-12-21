import { syntaxTree } from "@codemirror/language";
import { Facet, type Range, StateEffect, type Text } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { audioFile, imageFile, noteFileURL } from "../preview/images";
import { unescaped } from "./image-text";

type Tree = ReturnType<typeof syntaxTree>;

/**
 * An image a line asks for. `url` is undefined when nothing may load it, such as a path above the
 * notes folder. `caption` is the image's title, which the widget draws under it (M24.12).
 */
export interface InlineImage {
  at: number;
  path: string;
  alt: string;
  url: string | undefined;
  caption?: string;
}

/** Whether Settings lets remote images load. */
export const remoteImagesOn = Facet.define<boolean, boolean>({ combine: (values) => values.some(Boolean) });

const remote = /^https?:\/\//i;
const scheme = /^[a-z][a-z0-9+.-]*:/i;

/** `![alt](path)`'s path, with the angle brackets a path with spaces needs taken off. */
export function imagePath(image: { getChild(name: string): { from: number; to: number } | null }, doc: Text): string | undefined {
  const url = image.getChild("URL");
  return url ? doc.sliceString(url.from, url.to).replace(/^<(.*)>$/, "$1") : undefined;
}

/** Whether `path` draws an image. A remote one needs the setting, and any other scheme draws none. */
/** A recording is no image: the preview plays it, and its link stays as written in the editor (M41.8). */
export const drawsImage = (path: string, remoteAllowed: boolean) => !audioFile.test(path.replace(/[?#].*$/, "")) && (remote.test(path) ? remoteAllowed : !scheme.test(path));

/** `![[a.png|300]]`'s path, or undefined for an embed that is not an image. */
export function embedPath(text: string): string | undefined {
  if (!text.startsWith("![[")) return undefined;
  const target = text.slice(3, -2).split("|")[0]?.trim() ?? "";
  // An embed names a file in the notes folder, so a web address in one is no image (M12b-P2-2).
  return imageFile.test(target) && !/^[a-z][a-z0-9+.-]*:/i.test(target) ? target : undefined;
}

/** The images in `ranges`, in document order. Nothing here loads them. */
export function imagesIn(tree: Tree, doc: Text, ranges: readonly { from: number; to: number }[], noteId: string, remoteAllowed: boolean): InlineImage[] {
  const images: InlineImage[] = [];
  for (const { from, to } of ranges) {
    tree.iterate({
      from,
      to,
      enter: (node) => {
        const at = doc.lineAt(node.from).to;
        if (node.name === "Image") {
          const path = imagePath(node.node, doc);
          if (path !== undefined && drawsImage(path, remoteAllowed)) {
            const alt = doc.sliceString(node.from, node.to).match(/^!\[(.*?)\]/)?.[1] ?? "";
            const title = node.node.getChild("LinkTitle");
            const caption = title ? unescaped(doc.sliceString(title.from + 1, title.to - 1)) : "";
            images.push({ at, path, alt, url: remote.test(path) ? path : noteFileURL(noteId, path), ...(caption === "" ? {} : { caption }) });
          }
          return false;
        }
        if (node.name === "WikiLink") {
          const path = embedPath(doc.sliceString(node.from, node.to));
          // An embed's path starts at the notes folder, whichever folder the note is in.
          if (path !== undefined) images.push({ at, path, alt: path, url: noteFileURL("Root.md", path) });
          return false;
        }
        return true;
      },
    });
  }
  return images;
}

function missing(path: string): HTMLElement {
  const note = document.createElement("span");
  note.className = "cm-image-missing";
  note.textContent = `Image not found ${path}`;
  return note;
}

const settled = StateEffect.define<null>();

/** Tries each picture that would not load again, as when Restore puts a file back (M24.51). */
export const retryImages = StateEffect.define<null>();

/**
 * An image under its line. It is an inline widget set to block, since a plugin cannot add a block.
 * It arrives once its file has loaded, because CodeMirror measures a line when it redraws one, and
 * an image that grew afterwards would leave every position below it wrong in a note shorter than
 * the window, where the content's height does not change.
 */
class ImageWidget extends WidgetType {
  constructor(
    private readonly image: InlineImage,
    private readonly found: boolean,
  ) {
    super();
  }

  override eq(other: ImageWidget) {
    return other.image.url === this.image.url && other.image.path === this.image.path && other.found === this.found && other.image.alt === this.image.alt && other.image.caption === this.image.caption;
  }

  toDOM() {
    const holder = document.createElement("span");
    holder.className = "cm-image";
    const { url, path, alt, caption } = this.image;
    if (url === undefined || !this.found) {
      holder.append(missing(path));
      return holder;
    }
    const picture = document.createElement("img");
    picture.loading = "lazy";
    picture.alt = alt;
    picture.src = url;
    holder.append(picture);
    if (caption !== undefined) {
      const under = document.createElement("span");
      under.className = "cm-image-caption";
      under.textContent = caption;
      holder.append(under);
    }
    return holder;
  }

  override ignoreEvent() {
    return false;
  }
}

/** Keeps the widgets for the images in view. Each file loads aside first, and the page reuses it. */
class ImagesUnderLines {
  decorations: DecorationSet;
  /** Whether each file loaded, undefined while it is loading. A file that loaded stays for one opening of a note. */
  private readonly loaded = new Map<string, boolean | undefined>();
  /** When each file failed. A failed file is tried again when its line is drawn after three seconds, as a file copied in after the note opened would be missed (M12b-P2-3). */
  private readonly failedAt = new Map<string, number>();

  constructor(
    private readonly view: EditorView,
    private readonly noteId: () => string,
  ) {
    this.decorations = this.build();
  }

  update(update: ViewUpdate) {
    const answered = update.transactions.some((transaction) => transaction.effects.some((effect) => effect.is(settled)));
    const retry = update.transactions.some((transaction) => transaction.effects.some((effect) => effect.is(retryImages)));
    if (retry) for (const [url, found] of this.loaded) if (found === false) this.loaded.delete(url);
    if (answered || retry || update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
      this.decorations = this.build();
    }
  }

  private load(url: string) {
    const settle = (found: boolean) => {
      this.loaded.set(url, found);
      if (!found) this.failedAt.set(url, Date.now());
      this.view.dispatch({ effects: settled.of(null) });
    };
    const probe = new Image();
    probe.addEventListener("load", () => settle(true));
    probe.addEventListener("error", () => settle(false));
    probe.src = url;
  }

  private build(): DecorationSet {
    const { state, visibleRanges } = this.view;
    const ranges: Range<Decoration>[] = [];
    for (const image of imagesIn(syntaxTree(state), state.doc, visibleRanges, this.noteId(), state.facet(remoteImagesOn))) {
      const { url } = image;
      if (url !== undefined && this.loaded.get(url) === false && Date.now() - (this.failedAt.get(url) ?? 0) > 3000) this.loaded.delete(url);
      if (url !== undefined && !this.loaded.has(url)) {
        this.loaded.set(url, undefined);
        this.load(url);
        continue;
      }
      const found = url === undefined ? false : this.loaded.get(url);
      if (found !== undefined) ranges.push(Decoration.widget({ widget: new ImageWidget(image, found), side: 1 }).range(image.at));
    }
    return Decoration.set(ranges, true);
  }
}

/** Images under their lines, SPEC "Editor typography" U16. `noteId` names the open note. */
export const inlineImages = (noteId: () => string) => ViewPlugin.define((view) => new ImagesUnderLines(view, noteId), { decorations: (plugin) => plugin.decorations });
