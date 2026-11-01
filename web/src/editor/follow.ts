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

/**
 * The link whose text holds the character at `pos`, as the preview would open it: an inline link
 * or autolink by its URL as written, a bare URL with `http://` before `www.` as linkify writes it,
 * and a wikilink by its target. A reference link and an image open nothing.
 */
export function linkAt(state: EditorState, pos: number): FollowedLink | null {
  for (let node: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent) {
    switch (node.name) {
      case "WikiLink":
        return wikilink(state.sliceDoc(node.from, node.to));
      case "Link":
      case "Autolink": {
        const url = node.getChild("URL");
        return url ? { type: "openLink", href: state.sliceDoc(url.from, url.to) } : null;
      }
      case "URL": {
        const parent = node.parent?.name;
        if (parent === "Link" || parent === "Autolink") continue;
        if (parent === "Image" || parent === "LinkReference") return null;
        const href = state.sliceDoc(node.from, node.to);
        return { type: "openLink", href: /^www\./i.test(href) ? `http://${href}` : href };
      }
      case "Image":
        return null;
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
