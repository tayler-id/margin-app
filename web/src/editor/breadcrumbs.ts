import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { type Heading, readHeading } from "./outline";

/**
 * The headings whose sections hold `pos`, outermost first (M24.16). A section runs from its
 * heading's line to the next heading of its level or higher, and only headings outside quotes
 * and lists start one, as in `sections.ts`. A skipped level stays as written. An empty heading
 * still ends the sections under it, and shows no name. Only the text before `pos` is read.
 */
export function headingPath(state: EditorState, pos: number): Heading[] {
  const tree = ensureSyntaxTree(state, pos, 200) ?? syntaxTree(state);
  const open: Heading[] = [];
  tree.iterate({
    to: pos,
    enter: (node) => {
      const heading = readHeading(state, node);
      if (!heading) return node.name === "Document";
      while ((open.at(-1)?.level ?? 0) >= heading.level) open.pop();
      open.push(heading);
      return false;
    },
  });
  return open.filter(({ text }) => text !== "");
}

/**
 * The heading path at the footer's left end, for VoiceOver a navigation named Heading path. Each
 * heading is a button that goes to it, and an arrow that is not read out stands between two.
 */
export class HeadingPathBar {
  readonly dom = document.createElement("nav");

  constructor(private readonly jump: (end: number) => void) {
    this.dom.className = "counts-path";
    this.dom.setAttribute("aria-label", "Heading path");
    this.dom.hidden = true;
  }

  show(path: readonly Heading[]): void {
    this.dom.replaceChildren(
      ...path.flatMap((heading, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = heading.text;
        button.title = heading.text;
        button.addEventListener("click", () => this.jump(heading.end));
        if (index === 0) return [button];
        const mark = document.createElement("span");
        mark.className = "counts-path-mark";
        mark.setAttribute("aria-hidden", "true");
        mark.textContent = "›";
        return [mark, button];
      }),
    );
    this.dom.hidden = path.length === 0;
  }
}
