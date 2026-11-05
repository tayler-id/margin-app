import { deleteMarkupBackward } from "@codemirror/lang-markdown";
import { Prec } from "@codemirror/state";
import { type Command, keymap } from "@codemirror/view";
import { closeFind, findNext, findPrevious, openFind, useSelection } from "./find";
import { setHeading, toggleFence, toggleInline, toggleLink, toggleList, toggleTaskBox } from "./format";
import { continueList, indentListItems, outdentListItems } from "./lists";
import { closeOutline, openOutline } from "./outline";
import { closePopover } from "./popover";

export interface Shortcut {
  /** The CodeMirror key name the keymap binds. Rows without one describe a mouse action or a typed trigger. */
  key?: string;
  /** The keys as the spec's keyboard map and the shortcut sheet write them. */
  keys: string;
  action: string;
  /** The shortcut sheet's group. */
  group: string;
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

const headings: Shortcut[] = [1, 2, 3, 4, 5, 6].map((level) => ({ key: `Mod-Alt-${level}`, keys: `⌥⌘${level}`, action: `Heading ${level}`, group: "Blocks", run: setHeading(level) }));

/**
 * Every key the editor binds, in the order the shortcut sheet lists each group. The editor's
 * keymap is built from this table and nothing else, so the sheet cannot miss a key.
 */
export const editorShortcuts: readonly Shortcut[] = [
  { key: "Enter", keys: "↩", action: "Continue a list or quote", group: "Lists", run: editing(continueList), preventDefault: false },
  { key: "Backspace", keys: "⌫", action: "Remove a list or quote mark", group: "Lists", run: editing(deleteMarkupBackward), preventDefault: false },
  { key: "Tab", keys: "Tab", action: "Nest a list item", group: "Lists", run: indentListItems },
  { key: "Shift-Tab", keys: "⇧Tab", action: "Unnest a list item", group: "Lists", run: outdentListItems },
  { key: "Mod-b", keys: "⌘B", action: "Bold", group: "Format", run: toggleInline("**") },
  { key: "Mod-i", keys: "⌘I", action: "Italic", group: "Format", run: toggleInline("*") },
  { key: "Mod-Shift-x", keys: "⇧⌘X", action: "Strikethrough", group: "Format", run: toggleInline("~~") },
  { key: "Mod-Shift-c", keys: "⇧⌘C", action: "Inline code", group: "Format", run: toggleInline("`") },
  { key: "Mod-k", keys: "⌘K", action: "Link", group: "Links", run: toggleLink },
  ...headings,
  { key: "Mod-Alt-0", keys: "⌥⌘0", action: "Paragraph", group: "Blocks", run: setHeading(0) },
  { key: "Mod-Shift-8", keys: "⇧⌘8", action: "Bullet list", group: "Blocks", run: toggleList("bullet") },
  { key: "Mod-Shift-7", keys: "⇧⌘7", action: "Numbered list", group: "Blocks", run: toggleList("ordered") },
  { key: "Mod-Shift-t", keys: "⇧⌘T", action: "Task item", group: "Blocks", run: toggleList("task") },
  { key: "Mod-Shift-l", keys: "⇧⌘L", action: "Toggle the checkbox", group: "Blocks", run: toggleTaskBox },
  { key: "Mod-Shift-k", keys: "⇧⌘K", action: "Fenced code block", group: "Blocks", run: toggleFence },
  { key: "Mod-f", keys: "⌘F", action: "Find", group: "Find", run: (view) => openFind(view, false) },
  { key: "Mod-Alt-f", keys: "⌥⌘F", action: "Find and replace", group: "Find", run: (view) => openFind(view, true) },
  { key: "Mod-g", keys: "⌘G", action: "Find next", group: "Find", run: findNext },
  { key: "Mod-Shift-g", keys: "⇧⌘G", action: "Find previous", group: "Find", run: findPrevious },
  { key: "Mod-e", keys: "⌘E", action: "Use selection for find", group: "Find", run: useSelection },
  { key: "Mod-Shift-o", keys: "⇧⌘O", action: "Outline", group: "Find", run: openOutline },
  { key: "Escape", keys: "Esc", action: "Close find or outline", group: "Find", run: (view) => closeFind(view) || closeOutline(view) || closePopover(view), preventDefault: false },
  { keys: "⌘-click", action: "Open a link", group: "Links" },
  { keys: "[[", action: "Link to a note", group: "Links" },
];

/** The sheet's rows, with the six heading keys on one row. */
export const sheetShortcuts: readonly Shortcut[] = editorShortcuts
  .filter(({ action }) => !/^Heading [2-6]$/.test(action))
  .map((row) => (row.action === "Heading 1" ? { ...row, keys: "⌥⌘1–6", action: "Heading 1 to 6" } : row));

// Above CodeMirror's defaults, below the completion list's own keys, so Enter picks a completion.
export const editorKeymap = Prec.high(
  keymap.of(editorShortcuts.flatMap(({ key, run, preventDefault }) => (key && run ? [{ key, run, preventDefault: preventDefault ?? true }] : []))),
);
