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

/** A file name an embed draws as an image. */
export const imageFile = /\.(png|jpe?g|gif|svg|webp|avif|bmp|heic)$/i;

/** Points each relative image under `root` at the notes folder, through margin-file. */
export function resolveImages(root: ParentNode, noteId: string): void {
  for (const image of root.querySelectorAll("img[src]")) {
    const url = noteFileURL(noteId, image.getAttribute("src") ?? "");
    if (url) image.setAttribute("src", url);
  }
}
