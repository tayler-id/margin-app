import { type Completion, type CompletionContext, type CompletionResult, pickedCompletion } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import { openAIMenu } from "../ai/run";
import { aiEnabled, keyLabel } from "../commands/registry";
import { diagramTemplates } from "../diagrams/templates";
import type { ExtensionName } from "../flavors/names";
import { expandSnippet } from "../snippets/expand";
import { parseSnippet, type SnippetPart } from "../snippets/parse";
import type { Snippet } from "../snippets/builtin";
import type { Template } from "../templates/builtin";
import { putSnippet } from "./snippets";
import { inside, notProse } from "./wikilinks";
import type { PluginSpec } from "../bridge/protocol";
import { pluginSlashRows, runPluginSlash } from "../plugins/commands";

export interface SlashItem {
  title: string;
  /** The keys of the command that does the same, read from the registry. */
  readonly keys?: string | undefined;
  /** The row shows only when the note's flavor has one of these. */
  needs?: readonly ExtensionName[];
  /** Opens the list of AI commands rather than inserting, and shows only while AI is on. */
  ai?: true;
  /** The caret lands between `before` and `after`. A row has these or a `body`. */
  before?: string;
  after?: string;
  /** A snippet body. The snippet engine puts it in, so its fields take Tab (M18.3). */
  body?: string;
  /** A snippet of the user's, already parsed, which goes in where the caret is (M18.5). */
  parts?: readonly SnippetPart[];
  /** The kicker the row sits under. Rows with none come first. */
  section?: string;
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
  { title: "Calc block", body: "```calc\n$0\n```" },
  { title: "SQL block", body: "```sql\n$0\n```" },
  // M38.5: Pandoc's raw HTML block, which draws as the page it makes (D56).
  { title: "HTML block", body: "```{=html}\n$0\n```" },
  { title: "Mermaid diagram", needs: ["mermaid"], before: "```mermaid\n", after: "\n```" },
  { title: "Callout", needs: ["callouts", "githubAlerts"], before: "> [!NOTE]\n> " },
  { title: "AI…", ai: true, before: "" },
];

/** The rows that `query` matches, ignoring case, among those the note's flavor can show. */
export function slashRows(query: string, has: (name: ExtensionName) => boolean): readonly SlashItem[] {
  const wanted = query.toLowerCase();
  return slashItems.filter(({ title, needs, ai }) => (needs?.some(has) ?? true) && (!ai || aiEnabled()) && title.toLowerCase().includes(wanted));
}

/** A block after text on its line starts on a line of its own. */
const gapAfter = (lineBefore: string): string => (lineBefore.trim() === "" ? "" : "\n\n");

/** The snippet a row puts in, or null for a row that has `before` and `after`. A body starts on its own line, and the user's snippet goes in as it is. */
export function slashParts({ body, parts }: SlashItem, lineBefore: string): SnippetPart[] | null {
  if (parts) return [...parts];
  return body === undefined ? null : parseSnippet(gapAfter(lineBefore) + body);
}

/**
 * One row for each of the user's prose snippets whose name or trigger `query` matches, ignoring
 * case, under the Snippets kicker. A snippet for a fence has no row, since the list never opens
 * in code.
 */
export function snippetRows(query: string, snippets: readonly Snippet[]): SlashItem[] {
  const wanted = query.toLowerCase();
  return snippets
    .filter(({ name, trigger, scope }) => scope === "prose" && (name.toLowerCase().includes(wanted) || trigger.toLowerCase().includes(wanted)))
    .map(({ name, parts }) => ({ title: name, parts, section: "Snippets" }));
}

/** One row for each diagram template `query` matches, under the Diagrams kicker, in a flavor that draws Mermaid (M24.13). */
export function diagramRows(query: string, has: (name: ExtensionName) => boolean): SlashItem[] {
  if (!has("mermaid")) return [];
  const wanted = query.toLowerCase();
  // Flowchart is a diagram too, so every row answers to the word.
  return diagramTemplates.filter(({ name }) => `${name} diagram`.toLowerCase().includes(wanted)).map(({ name, body }) => ({ title: name, body: `\`\`\`mermaid\n${body}\n\`\`\``, section: "Diagrams" }));
}

/** One row for each template whose name `query` matches, ignoring case, under the Templates kicker. */
export function templateRows(query: string, templates: readonly Template[]): SlashItem[] {
  const wanted = query.toLowerCase();
  return templates.filter(({ name }) => name.toLowerCase().includes(wanted)).map(({ name, body }) => ({ title: name, body, section: "Templates" }));
}

const unfilled = { TITLE: "", DATE: "", TIME: "", CLIPBOARD: "" };

/** What a row puts in the note before any field or variable is filled, and where the caret goes. */
export function slashInsert(item: SlashItem, lineBefore: string): { insert: string; caret: number } {
  const parts = slashParts(item, lineBefore);
  if (parts) {
    const { text, stops } = expandSnippet(parts, unfilled);
    return { insert: text, caret: stops[0]?.ranges[0]?.from ?? text.length };
  }
  const { before = "", after = "" } = item;
  const gap = gapAfter(lineBefore);
  return { insert: gap + before + after, caret: gap.length + before.length };
}

/** The kickers, in the order their groups come after the block rows. */
const sections: readonly string[] = ["Diagrams", "Snippets", "Templates", "Plugins"];

const typed = /\/[\w -]*$/;
export { notProse };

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
    const lineBefore = view.state.sliceDoc(line.from, from);
    const parts = slashParts(item, lineBefore);
    if (parts) {
      putSnippet(view, parts, from, to);
      return;
    }
    const { insert, caret } = slashInsert(item, lineBefore);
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
 * Typing `/` at a line's start or after a space, in prose, lists blocks to insert, then the
 * templates under their kicker. The list filters for itself, since autocomplete's own filter sorts
 * by name and the rows have an order.
 */
export function slashSource(has: (name: ExtensionName) => boolean, templates: () => readonly Template[] = () => [], snippets: () => readonly Snippet[] = () => [], plugins: () => readonly PluginSpec[] = () => []) {
  return (context: CompletionContext): CompletionResult | null => {
    const match = context.matchBefore(typed);
    if (!match) return null;
    const line = context.state.doc.lineAt(match.from);
    const before = context.state.sliceDoc(match.from - 1, match.from);
    if (match.from > line.from && !/\s/.test(before)) return null;
    if (inside(context.state, match.from, notProse)) return null;
    const query = match.text.slice(1);
    const rows = [...slashRows(query, has), ...diagramRows(query, has), ...snippetRows(query, snippets()), ...templateRows(query, templates())];
    return {
      from: match.from,
      filter: false,
      options: [
        ...rows.map(
          (item): SlashCompletion => ({ label: item.title, apply: apply(item), ...(item.keys ? { keys: item.keys } : {}), ...(item.section ? { section: { name: item.section, rank: sections.indexOf(item.section) } } : {}) }),
        ),
        // A plugin's row waits for the plugin's answer, which takes the typed slash's place (M32.4).
        ...pluginSlashRows(query, plugins()).map(
          ({ name, id, title }): SlashCompletion => ({ label: title, apply: (view, _completion, from, to) => void runPluginSlash(view, name, id, from, to), section: { name: "Plugins", rank: sections.indexOf("Plugins") } }),
        ),
      ],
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

/** M38.5: Insert HTML Block in the palette, which puts the slash menu's HTML block at the caret, on a line of its own. */
export function insertHTMLBlock(view: EditorView): boolean {
  const item = slashItems.find(({ title }) => title === "HTML block");
  if (!item || view.state.readOnly) return false;
  const { head } = view.state.selection.main;
  const line = view.state.doc.lineAt(head);
  const parts = slashParts(item, view.state.sliceDoc(line.from, head));
  if (!parts) return false;
  putSnippet(view, parts, head, head);
  return true;
}
