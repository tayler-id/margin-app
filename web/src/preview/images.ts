/**
 * The margin-file URL for an image path written relative to the note `noteId`, both relative to
 * the notes root, so a note in `Journal/` reaches `../attachments/a.png` as
 * `margin-file:///attachments/a.png`. Paths with a scheme, protocol-relative or absolute paths,
 * fragments, and paths that climb above the notes folder give undefined and stay as written.
 */
export function noteFileURL(noteId: string, src: string): string | undefined {
  if (src === "" || src.startsWith("/") || src.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(src)) return undefined;
  const path = src.replace(/[?#].*$/, "");
  const parts = noteId.split("/").slice(0, -1);
  for (const segment of path.split("/")) {
    let name: string;
    try {
      name = decodeURIComponent(segment);
    } catch {
      name = segment;
    }
    if (name === "" || name === ".") continue;
    if (name === "..") {
      if (parts.length === 0) return undefined;
      parts.pop();
    } else {
      parts.push(name);
    }
  }
  return parts.length === 0 ? undefined : `margin-file:///${parts.map(encodeURIComponent).join("/")}`;
}

/** A file name the preview plays as a recording (M41.8). */
export const audioFile = /\.(m4a|mp3|wav|aiff?|caf)$/i;

/** An image whose file is a recording plays as an audio player in the preview, named by its alt text (M41.8). */
export function playAudio(root: ParentNode): void {
  for (const image of root.querySelectorAll("img[src]")) {
    const src = image.getAttribute("src") ?? "";
    if (!audioFile.test(src.replace(/[?#].*$/, ""))) continue;
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.preload = "metadata";
    audio.src = src;
    audio.setAttribute("aria-label", image.getAttribute("alt") || "Recording");
    image.replaceWith(audio);
  }
}

/** A file name an embed draws as an image. */
export const imageFile = /\.(png|jpe?g|gif|svg|webp|avif|bmp|heic)$/i;

/**
 * Draws an image that stands alone in its paragraph and has a title as a figure with the title as
 * its caption (M24.12). The Markdown renderer's own HTML is left as CommonMark gives it, and this
 * is done to the nodes afterwards, in the preview and in what is exported. The caption is drawn
 * once, so the image loses the title that would show it again as a tooltip.
 *
 * A numbered image (M24.15) is a figure with or without a title. Its caption starts with its
 * number, and the figure takes its label as its id, which a reference's link goes to.
 */
export function captionImages(root: ParentNode): void {
  for (const image of root.querySelectorAll("p > img[title], p > img[data-figure]")) {
    const paragraph = image.parentElement;
    const title = image.getAttribute("title") ?? "";
    const number = image.getAttribute("data-figure");
    if (!paragraph || (title === "" && number === null) || [...paragraph.childNodes].some((node) => node !== image && (node.textContent ?? "").trim() !== "")) continue;
    const figure = document.createElement("figure");
    figure.className = "image";
    for (const { name, value } of paragraph.attributes) figure.setAttribute(name, value);
    const caption = document.createElement("figcaption");
    if (number !== null) {
      const numbered = document.createElement("span");
      numbered.className = "figure-number";
      numbered.textContent = `Figure ${number}`;
      caption.append(numbered, title === "" ? "" : ": ");
      figure.id = image.getAttribute("data-label") ?? "";
    }
    caption.append(title);
    image.removeAttribute("title");
    figure.append(image, caption);
    paragraph.replaceWith(figure);
  }
}

/** Points each relative image under `root` at the notes folder, through margin-file. */
export function resolveImages(root: ParentNode, noteId: string): void {
  for (const image of root.querySelectorAll("img[src]")) {
    const url = noteFileURL(noteId, image.getAttribute("src") ?? "");
    if (url) image.setAttribute("src", url);
  }
}
