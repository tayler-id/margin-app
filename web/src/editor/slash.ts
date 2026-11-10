import { type Completion, type CompletionContext, type CompletionResult, pickedCompletion } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import { openAIMenu } from "../ai/run";
import { aiEnabled, keyLabel } from "../commands/registry";
import type { ExtensionName } from "../flavors/names";
import { code, inside } from "./wikilinks";

export interface SlashItem {
  title: string;
  /** The keys of the command that does the same, read from the registry. */
  readonly keys?: string | undefined;
  /** The row shows only when the note's flavor has one of these. */
  needs?: readonly ExtensionName[];
  /** Opens the list of AI commands rather than inserting, and shows only while AI is on. */
  ai?: true;
  /** The caret lands between `before` and `after`. */
  before: string;
  after?: string;
}

const keyed = (command: string, row: Omit<SlashItem, "keys">): SlashItem => ({
  ...row,
  get keys() {
    return keyLabel(command);
  },
});

/** The slash menu's rows, in order, SPEC "Editor typography" U17. */
export const slashItems: readonly SlashItem[] = [
  keyed("editor.heading1", { title: "Heading 1", before: "# " }),
  keyed("editor.heading2", { title: "Heading 2", before: "## " }),
  keyed("editor.heading3", { title: "Heading 3", before: "### " }),
  keyed("editor.bulletList", { title: "Bullet list", before: "- " }),
  keyed("editor.numberedList", { title: "Numbered list", before: "1. " }),
  keyed("editor.taskItem", { title: "Task", before: "- [ ] " }),
  { title: "Quote", before: "> " },
  keyed("editor.fence", { title: "Code block", before: "```\n", after: "\n```" }),
  { title: "Table", before: "| ", after: " |  |\n| --- | --- |\n|  |  |" },
  { title: "Divider", before: "---\n\n" },
  { title: "Image", before: "![](", after: ")" },
  { title: "Math block", before: "$$\n", after: "\n$$" },
  { title: "Calc block", before: "```calc\n", after: "\n```" },
  { title: "Mermaid diagram", needs: ["mermaid"], before: "```mermaid\n", after: "\n```" },
  { title: "Callout", needs: ["callouts", "githubAlerts"], before: "> [!NOTE]\n> " },
  { title: "AI…", ai: true, before: "" },
];

/** The rows that `query` matches, ignoring case, among those the note's flavor can show. */
export function slashRows(query: string, has: (name: ExtensionName) => boolean): readonly SlashItem[] {
  const wanted = query.toLowerCase();
  return slashItems.filter(({ title, needs, ai }) => (needs?.some(has) ?? true) && (!ai || aiEnabled()) && title.toLowerCase().includes(wanted));
}

/** What a row puts in the note. A block after text on its line starts on a line of its own. */
export function slashInsert({ before, after = "" }: SlashItem, lineBefore: string): { insert: string; caret: number } {
  const gap = lineBefore.trim() === "" ? "" : "\n\n";
  return { insert: gap + before + after, caret: gap.length + before.length };
}

const typed = /\/[\w -]*$/;
export const notProse: ReadonlySet<string> = new Set([...code, "FrontMatter", "InlineMath", "BlockMath"]);

interface SlashCompletion extends Completion {
  keys?: string;
}

function apply(item: SlashItem) {
  return (view: EditorView, completion: Completion, from: number, to: number) => {
    if (item.ai) {
      view.dispatch({ changes: { from, to }, annotations: pickedCompletion.of(completion), userEvent: "input.complete" });
      openAIMenu(view);
      return;
    }
    const line = view.state.doc.lineAt(from);
    const { insert, caret } = slashInsert(item, view.state.sliceDoc(line.from, from));
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + caret },
      annotations: pickedCompletion.of(completion),
      userEvent: "input.complete",
      scrollIntoView: true,
    });
  };
}

/**
 * Typing `/` at a line's start or after a space, in prose, lists blocks to insert. The list filters
 * for itself, since autocomplete's own filter sorts by name and the rows have an order.
 */
export function slashSource(has: (name: ExtensionName) => boolean) {
  return (context: CompletionContext): CompletionResult | null => {
    const match = context.matchBefore(typed);
    if (!match) return null;
    const line = context.state.doc.lineAt(match.from);
    const before = context.state.sliceDoc(match.from - 1, match.from);
    if (match.from > line.from && !/\s/.test(before)) return null;
    if (inside(context.state, match.from, notProse)) return null;
    const rows = slashRows(match.text.slice(1), has);
    return {
      from: match.from,
      filter: false,
      options: rows.map((item): SlashCompletion => ({ label: item.title, apply: apply(item), ...(item.keys ? { keys: item.keys } : {}) })),
    };
  };
}

/** One keycap per key, at the right of a row with a shortcut. */
export const slashKeycaps = {
  position: 90,
  render(completion: SlashCompletion): HTMLElement | null {
    if (!completion.keys) return null;
    const keys = document.createElement("span");
    keys.className = "cm-slash-keys";
    for (const key of completion.keys) {
      const cap = document.createElement("span");
      cap.className = "keycap";
      cap.textContent = key;
      keys.append(cap);
    }
    return keys;
  },
};
