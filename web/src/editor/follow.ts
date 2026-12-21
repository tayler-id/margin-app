import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

export type FollowedLink = { type: "openLink"; href: string } | { type: "openWikiLink"; target: string; create: boolean };

/** A wikilink's target, read the way the renderer reads it: before the alias bar, trimmed, keeping a `#heading`. */
function wikilink(source: string): FollowedLink {
  const embed = source.startsWith("!");
  const inner = source.slice(embed ? 3 : 2, -2);
  const split = inner.search(/\\?\|/);
  return { type: "openWikiLink", target: (split === -1 ? inner : inner.slice(0, split)).trim(), create: !embed };
}

/** A reference link's definition in the note, by its label as CommonMark matches one: case and runs of space ignored. */
function definition(state: EditorState, label: string): string | null {
  const wanted = label.trim().replace(/\s+/g, " ").toLowerCase();
  let href: string | null = null;
  syntaxTree(state).iterate({
    enter: (node) => {
      if (href !== null) return false;
      if (node.name !== "LinkReference") return true;
      const name = node.node.getChild("LinkLabel");
      const url = node.node.getChild("URL");
      if (name && url && state.sliceDoc(name.from + 1, name.to - 1).trim().replace(/\s+/g, " ").toLowerCase() === wanted) href = state.sliceDoc(url.from, url.to);
      return false;
    },
  });
  return href;
}

/**
 * The link whose text holds the character at `pos`, as the preview would open it: an inline link
 * or autolink by its URL as written, a reference link by its definition, a bare URL with `http://`
 * before `www.` as linkify writes it, and a wikilink by its target. An image inside a link follows
 * the link, and an image alone opens nothing.
 */
export function linkAt(state: EditorState, pos: number): FollowedLink | null {
  for (let node: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) {
    switch (node.name) {
      case "WikiLink":
        return wikilink(state.sliceDoc(node.from, node.to));
      case "Link":
      case "Autolink": {
        const url = node.getChild("URL");
        if (url) return { type: "openLink", href: state.sliceDoc(url.from, url.to) };
        if (node.name === "Autolink") return null;
        // A reference link names its definition by its label, or by its own text when the label is empty.
        const label = node.getChild("LinkLabel");
        const marks = node.getChildren("LinkMark");
        const named = label && label.to - label.from > 2 ? state.sliceDoc(label.from + 1, label.to - 1) : marks[0] && marks[1] ? state.sliceDoc(marks[0].to, marks[1].from) : "";
        const href = named === "" ? null : definition(state, named);
        return href === null ? null : { type: "openLink", href };
      }
      case "URL": {
        const parent = node.parent?.name;
        if (parent === "Link" || parent === "Autolink") continue;
        if (parent === "Image") continue;
        if (parent === "LinkReference") return null;
        const href = state.sliceDoc(node.from, node.to);
        return { type: "openLink", href: /^www\./i.test(href) ? `http://${href}` : href };
      }
      case "Image":
        continue;
    }
  }
  return null;
}

/** ⌘-click on a link opens it. Any other ⌘-click keeps CodeMirror's meaning, adding a caret. */
export function followLinks(open: (link: FollowedLink) => void) {
  return EditorView.domEventHandlers({
    mousedown(event, view) {
      if (!event.metaKey || event.button !== 0 || event.shiftKey || event.altKey || event.ctrlKey) return false;
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
      // The pointer sits over the character after pos, or the one before it when left of pos.
      const box = view.coordsAtPos(pos, 1);
      const link = linkAt(view.state, box && event.clientX < box.left && pos > 0 ? pos - 1 : pos);
      if (!link) return false;
      event.preventDefault();
      open(link);
      return true;
    },
  });
}
