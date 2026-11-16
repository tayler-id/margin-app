import { acceptCompletion, type CompletionContext, type CompletionResult, completionStatus, selectedCompletion } from "@codemirror/autocomplete";
import { type Extension, Prec } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import shortcodes from "markdown-it-emoji/lib/data/full.mjs";
import { inside, notProse } from "./wikilinks";

/**
 * M33.5: typing `:` and two letters in prose, at a line's start or after a space, lists the
 * shortcodes of markdown-it-emoji's table, the preview's own, that start with the letters, then
 * those that hold them, eight at most. A pick puts in the shortcode in a flavor that draws it,
 * GitHub and All, as GitHub's own list does, and the emoji itself in the others, so the note shows
 * the emoji wherever it is opened.
 */
export function emojiMatches(query: string): { name: string; emoji: string }[] {
  const wanted = query.toLowerCase();
  const starts: { name: string; emoji: string }[] = [];
  const holds: { name: string; emoji: string }[] = [];
  for (const [name, emoji] of Object.entries(shortcodes)) {
    if (name.startsWith(wanted)) starts.push({ name, emoji });
    else if (name.includes(wanted)) holds.push({ name, emoji });
  }
  // The shortest name is the closest to what was typed.
  const closest = (a: { name: string }, b: { name: string }) => a.name.length - b.name.length || a.name.localeCompare(b.name);
  return [...starts.sort(closest), ...holds.sort(closest)].slice(0, 8);
}

export function emojiSource(drawsShortcodes: () => boolean) {
  return (context: CompletionContext): CompletionResult | null => {
    const match = context.matchBefore(/:[\w+-]{2,}/);
    if (!match) return null;
    const line = context.state.doc.lineAt(match.from);
    if (match.from > line.from && !/\s/.test(context.state.sliceDoc(match.from - 1, match.from))) return null;
    // A web address holds no space, so the rule above keeps the list out of one too.
    if (inside(context.state, match.from, notProse) || inside(context.state, context.pos, notProse)) return null;
    const rows = emojiMatches(match.text.slice(1));
    if (rows.length === 0) return null;
    const shortcode = drawsShortcodes();
    return { from: match.from, filter: false, options: rows.map(({ name, emoji }) => ({ label: `${emoji} :${name}:`, apply: shortcode ? `:${name}:` : emoji, type: "emoji" })) };
  };
}

/** Tab takes an emoji row too, and leaves every other list to its own keys. */
export const emojiTab: Extension = Prec.highest(
  keymap.of([{ key: "Tab", run: (view) => completionStatus(view.state) === "active" && selectedCompletion(view.state)?.type === "emoji" && acceptCompletion(view) }]),
);
