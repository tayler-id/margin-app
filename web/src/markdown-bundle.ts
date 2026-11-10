import type { BundleImage, MarkdownBundle } from "./bridge/protocol";
import type { ProfileName } from "./flavors/names";
import { editorParser } from "./editor/syntax";
import { titleOf } from "./editor/wikilinks";
import { imageFile, noteFileURL } from "./preview/images";


const htmlImage = /(<img\b[^>]*?\bsrc\s*=\s*)(?:(["'])(.*?)\2|([^\s"'>]+))/gi;

/** A link label as CommonMark matches it: case and runs of white space do not count. */
export const labelKey = (label: string) => label.trim().replace(/\s+/g, " ").toLowerCase();

/** `src`, read from the note `from`, as a path in the notes folder, or undefined when it leaves the folder or has a scheme. */
function inFolder(from: string, src: string): string | undefined {
  const url = noteFileURL(from, src);
  return url === undefined ? undefined : url.slice("margin-file:///".length).split("/").map(decodeURIComponent).join("/");
}

/** A file name as one segment of a Markdown link, with spaces and parentheses encoded so no angle brackets are needed. */
const encoded = (name: string) => encodeURIComponent(name).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * The note's text with each image it shows from the notes folder pointed at `attachments/`, as
 * `![](…)`, `![][ref]` through its definition, `![[…]]` and `<img src>` write them, outside code. A file keeps its name, and a second
 * file with the same name is numbered from 2, as a pasted image is. Remote images, paths that leave
 * the notes folder and anything inside code stay as written.
 */
export function markdownBundle(noteId: string, text: string, profile: ProfileName): MarkdownBundle {
  const images: BundleImage[] = [];
  const named = new Map<string, string>();
  const taken = new Set<string>();
  const nameFor = (path: string): string => {
    const known = named.get(path);
    if (known !== undefined) return known;
    const base = path.slice(path.lastIndexOf("/") + 1);
    const dot = base.lastIndexOf(".");
    const stem = dot > 0 ? base.slice(0, dot) : base;
    const extension = dot > 0 ? base.slice(dot) : "";
    let name = base;
    // The Mac's file system ignores case, so Map.png and map.png share a name.
    for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${stem} ${n}${extension}`;
    taken.add(name.toLowerCase());
    named.set(path, name);
    images.push({ path, name });
    return name;
  };
  const edits: { from: number; to: number; insert: string }[] = [];
  const tree = editorParser(profile).parse(text);
  // A reference image's file is in its definition, which may come after it.
  const definitions = new Map<string, { readonly from: number; readonly to: number }>();
  tree.iterate({
    enter: (node) => {
      if (node.name !== "LinkReference") return true;
      const label = node.node.getChild("LinkLabel");
      const url = node.node.getChild("URL");
      const key = label === null ? "" : labelKey(text.slice(label.from + 1, label.to - 1));
      if (url !== null && key !== "" && !definitions.has(key)) definitions.set(key, { from: url.from, to: url.to });
      return false;
    },
  });
  const rewritten = new Set<string>();
  tree.iterate({
    enter: (node) => {
      if (node.name === "Image") {
        let url: { readonly from: number; readonly to: number } | null = node.node.getChild("URL");
        if (url === null) {
          const label = node.node.getChild("LinkLabel");
          const named = label === null ? "" : text.slice(label.from + 1, label.to - 1);
          const alt = text.slice(node.from + 2, node.node.getChildren("LinkMark")[1]?.from ?? node.from + 2);
          const key = labelKey(named === "" ? alt : named);
          // A definition that several images share is rewritten once.
          url = rewritten.has(key) ? null : (definitions.get(key) ?? null);
          rewritten.add(key);
        }
        const path = url === null ? undefined : inFolder(noteId, text.slice(url.from, url.to).replace(/^<(.*)>$/, "$1"));
        if (url !== null && path !== undefined) edits.push({ from: url.from, to: url.to, insert: `attachments/${encoded(nameFor(path))}` });
        return false;
      }
      if (node.name === "WikiLink") {
        const raw = text.slice(node.from, node.to);
        const target = raw.slice(3, -2).split("|")[0] ?? "";
        // An embed's path starts at the notes folder, whichever folder the note is in.
        const path = raw.startsWith("![[") && imageFile.test(target.trim()) ? inFolder("Root.md", target.trim()) : undefined;
        if (path !== undefined) edits.push({ from: node.from + 3, to: node.from + 3 + target.length, insert: `attachments/${nameFor(path)}` });
        return false;
      }
      if (node.name === "HTMLTag" || node.name === "HTMLBlock") {
        for (const found of text.slice(node.from, node.to).matchAll(htmlImage)) {
          const src = found[3] ?? found[4] ?? "";
          const path = inFolder(noteId, src);
          const start = node.from + (found.index ?? 0) + (found[1]?.length ?? 0) + (found[2] === undefined ? 0 : 1);
          if (path !== undefined) edits.push({ from: start, to: start + src.length, insert: `attachments/${encoded(nameFor(path))}` });
        }
        return false;
      }
      return true;
    },
  });
  let out = text;
  for (const edit of edits.sort((a, b) => b.from - a.from)) out = out.slice(0, edit.from) + edit.insert + out.slice(edit.to);
  return { title: titleOf(noteId).title, text: out, images };
}
