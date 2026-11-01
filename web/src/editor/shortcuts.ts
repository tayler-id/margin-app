import { type Command, keymap } from "@codemirror/view";
import { setHeading, toggleFence, toggleInline, toggleLink, toggleList, toggleTaskBox } from "./format";

export interface Shortcut {
  /** The CodeMirror key name the keymap binds. */
  key: string;
  /** The keys as the spec's keyboard map and the shortcut sheet write them. */
  keys: string;
  action: string;
  run: Command;
}

const headings: Shortcut[] = [1, 2, 3, 4, 5, 6].map((level) => ({ key: `Mod-Alt-${level}`, keys: `⌥⌘${level}`, action: `Heading ${level}`, run: setHeading(level) }));

/** The editor rows of the spec's keyboard map. The keymap below and the shortcut sheet both read this table. */
export const editorShortcuts: readonly Shortcut[] = [
  { key: "Mod-b", keys: "⌘B", action: "Bold", run: toggleInline("**") },
  { key: "Mod-i", keys: "⌘I", action: "Italic", run: toggleInline("*") },
  { key: "Mod-Shift-x", keys: "⌘⇧X", action: "Strikethrough", run: toggleInline("~~") },
  { key: "Mod-Shift-c", keys: "⌘⇧C", action: "Inline code", run: toggleInline("`") },
  { key: "Mod-Shift-k", keys: "⌘⇧K", action: "Fenced code block", run: toggleFence },
  { key: "Mod-k", keys: "⌘K", action: "Link", run: toggleLink },
  ...headings,
  { key: "Mod-Alt-0", keys: "⌥⌘0", action: "Paragraph", run: setHeading(0) },
  { key: "Mod-Shift-8", keys: "⌘⇧8", action: "Bullet list", run: toggleList("bullet") },
  { key: "Mod-Shift-7", keys: "⌘⇧7", action: "Numbered list", run: toggleList("ordered") },
  { key: "Mod-Shift-t", keys: "⌘⇧T", action: "Task item", run: toggleList("task") },
  { key: "Mod-Shift-l", keys: "⌘⇧L", action: "Toggle the task checkbox on the current line", run: toggleTaskBox },
];

// preventDefault keeps WebKit's own ⌘B and ⌘I for editable content away from a read-only note,
// where the commands decline.
export const shortcutKeymap = keymap.of(editorShortcuts.map(({ key, run }) => ({ key, run, preventDefault: true })));
