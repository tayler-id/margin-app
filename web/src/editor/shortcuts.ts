import { deleteMarkupBackward } from "@codemirror/lang-markdown";
import { Prec } from "@codemirror/state";
import { type Command, keymap } from "@codemirror/view";
import { closeFind, findNext, findPrevious, openFind, useSelection } from "./find";
import { setHeading, toggleFence, toggleInline, toggleLink, toggleList, toggleTaskBox } from "./format";
import { continueList, indentListItems, outdentListItems } from "./lists";
import { closeOutline, openOutline } from "./outline";

export interface Shortcut {
  /** The CodeMirror key name the keymap binds. Rows without one describe a mouse action or a typed trigger. */
  key?: string;
  /** The keys as the spec's keyboard map and the shortcut sheet write them. */
  keys: string;
  action: string;
  run?: Command;
  /**
   * Whether the key's default is stopped even when the command declines. Formatting keys stop
   * WebKit's own ⌘B and ⌘I; Enter, Backspace and Esc pass on, so typing and native's Esc still work.
   */
  preventDefault?: boolean;
}

/** CodeMirror's Markdown commands skip the read-only check, and a read-only note can take focus to be searched. */
const editing =
  (command: Command): Command =>
  (view) =>
    !view.state.readOnly && command(view);

const headings: Shortcut[] = [1, 2, 3, 4, 5, 6].map((level) => ({ key: `Mod-Alt-${level}`, keys: `⌥⌘${level}`, action: `Heading ${level}`, run: setHeading(level) }));

/**
 * Every key the editor binds, in the order the shortcut sheet lists them. The editor's keymap is
 * built from this table and nothing else, so the sheet cannot miss a key.
 */
export const editorShortcuts: readonly Shortcut[] = [
  { key: "Enter", keys: "↩", action: "Continue a list or quote, or end it on an empty item", run: editing(continueList), preventDefault: false },
  { key: "Backspace", keys: "⌫", action: "Take off a list or quote mark at its start", run: editing(deleteMarkupBackward), preventDefault: false },
  { key: "Tab", keys: "Tab", action: "Nest a list item, or type a tab", run: indentListItems },
  { key: "Shift-Tab", keys: "⇧Tab", action: "Move a list item out a level", run: outdentListItems },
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
  { key: "Mod-f", keys: "⌘F", action: "Find", run: (view) => openFind(view, false) },
  { key: "Mod-Alt-f", keys: "⌥⌘F", action: "Find and replace", run: (view) => openFind(view, true) },
  { key: "Mod-g", keys: "⌘G", action: "Find next", run: findNext },
  { key: "Mod-Shift-g", keys: "⇧⌘G", action: "Find previous", run: findPrevious },
  { key: "Mod-e", keys: "⌘E", action: "Use the selection for find", run: useSelection },
  { key: "Mod-Shift-o", keys: "⌘⇧O", action: "Outline", run: openOutline },
  { key: "Escape", keys: "Esc", action: "Close the find bar or the outline", run: (view) => closeFind(view) || closeOutline(view), preventDefault: false },
  { keys: "⌘-click", action: "Open a link" },
  { keys: "[[", action: "Link to a note" },
];

// Above CodeMirror's defaults, below the completion list's own keys, so Enter picks a completion.
export const editorKeymap = Prec.high(
  keymap.of(editorShortcuts.flatMap(({ key, run, preventDefault }) => (key && run ? [{ key, run, preventDefault: preventDefault ?? true }] : []))),
);
