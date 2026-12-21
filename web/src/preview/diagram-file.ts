import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { erDiagramOf } from "../schema/er";
import { drawForFile, type Load } from "./post-render";

/** One of the note's diagrams as Mermaid text, with its place among them, counting from 1 (M24.14). */
export interface NoteDiagram {
  source: string;
  index: number;
  count: number;
}

interface Block {
  from: number;
  to: number;
  source: string;
}

/** Every diagram the note's blocks hold, in order: a mermaid block's text, and the entity relationship diagram of a sql block that holds a table. */
function diagramsIn(state: EditorState): Block[] {
  const found: Block[] = [];
  (ensureSyntaxTree(state, state.doc.length, 500) ?? syntaxTree(state)).iterate({
    enter: (node) => {
      if (node.name !== "FencedCode") return true;
      const info = node.node.getChild("CodeInfo");
      const text = node.node.getChild("CodeText");
      const language = info ? state.sliceDoc(info.from, info.to).trim().split(/\s+/)[0]?.toLowerCase() : undefined;
      const written = text ? state.sliceDoc(text.from, text.to) : "";
      const source = language === "mermaid" ? written.trim() : language === "sql" ? (erDiagramOf(written) ?? "") : "";
      if (source !== "") found.push({ from: node.from, to: node.to, source });
      return false;
    },
  });
  return found;
}

/**
 * The diagram to export: the one whose block the caret is in, fence lines and all. With the caret
 * in none it is the note's one diagram, and a note with several has none taken, since which one
 * is meant is the user's to say.
 */
export function diagramAt(state: EditorState): NoteDiagram | { missing: "none" | "several" } {
  const blocks = diagramsIn(state);
  const { head } = state.selection.main;
  const at = blocks.findIndex(({ from, to }) => from <= head && head <= to);
  const index = at >= 0 ? at : blocks.length === 1 ? 0 : -1;
  const block = blocks[index];
  if (!block) return { missing: blocks.length === 0 ? "none" : "several" };
  return { source: block.source, index: index + 1, count: blocks.length };
}

/** A diagram ready to be a file: an SVG that stands alone, its size in points, and a name with no extension. */
export interface DiagramFile {
  name: string;
  svg: string;
  width: number;
  height: number;
}

/**
 * Mermaid's drawing made to stand alone. Mermaid sizes it for a page, 100% wide up to a maximum,
 * and a file opened in another program has no page, so the size goes on the SVG from its viewBox.
 * It is written out as XML, which a file must be and a page's HTML is not. Null when it has no size.
 */
function standalone(drawn: string): { svg: string; width: number; height: number } | null {
  const holder = document.createElement("div");
  holder.innerHTML = drawn;
  const root = holder.querySelector("svg");
  const [, , width = 0, height = 0] = (root?.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  if (!root || !(width > 0) || !(height > 0)) return null;
  root.setAttribute("width", String(width));
  root.setAttribute("height", String(height));
  root.style.removeProperty("max-width");
  // Mermaid puts the words on a line over a half-clear box when they are SVG text, and the line
  // shows through them. The preview's words sit on a solid box, and so do a file's.
  const solid = document.createElementNS("http://www.w3.org/2000/svg", "style");
  solid.textContent = ".edgeLabel rect{opacity:1 !important;}";
  root.append(solid);
  return { svg: new XMLSerializer().serializeToString(root), width, height };
}

const missing = {
  none: "This note has no diagram to export.",
  several: "Put the caret in the diagram's block, then export it.",
};

/** The diagram at the caret as a file, or what to tell the user when there is none to give. */
export async function diagramFile(state: EditorState, title: string, load?: Load<typeof import("mermaid")>): Promise<DiagramFile | { problem: string }> {
  const found = diagramAt(state);
  if ("missing" in found) return { problem: missing[found.missing] };
  const drawn = await drawForFile(found.source, load);
  // Mermaid's reason runs to several lines, with the text and a pointer under it. The first says what and where.
  if ("error" in drawn) return { problem: `Mermaid could not draw this diagram. ${(drawn.error.split("\n")[0] ?? "").replace(/[:.]?\s*$/, ".")}` };
  const file = standalone(drawn.svg);
  if (!file) return { problem: "Mermaid drew this diagram with no size, so there is nothing to export." };
  return { name: found.count === 1 ? `${title} diagram` : `${title} diagram ${found.index}`, ...file };
}
