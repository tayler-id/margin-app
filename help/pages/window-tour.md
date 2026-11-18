---
title: A tour of the window
section: Get started
order: 4
summary: Learn the parts of the panel, from the search field and note list to the editor header, footer and palette.
---

# A tour of the window

The panel has a search field across the top, the note list on the left, and the editor on the right. Everything else, such as the [outline](outline-and-sections.md#open-the-outline), the [find bar](find-and-replace.md#find-text-in-a-note) and the command palette, opens over or above the editor and closes with Esc.

## The search field

The search field runs across the top of the panel and reads "Search or create a note". Type in it to filter the list. When the field holds text, its right end shows what Return will do, Open or Create. The pin glyph at the far right [keeps the window on top](panel.md#keep-the-window-on-top). See [Find and create notes](find-and-create.md).

Press ⌘L from anywhere in the panel to go back to the search field.

## The note list

Each row in the list shows a note's title, the time it last changed, and two lines from its text. A note in a subfolder starts those lines with its folder path. With the search field empty, the list falls into date sections, with pinned notes first. See [Rename, delete and organize notes](manage-notes.md).

The list's footer counts the notes, such as "7 notes", or "3 of 120 notes" while you search. The button at its right makes a new note.

- Press ⌘\ to show or hide the list.
- Press ⌃⌘S to show the folder column beside it.
- When the list has the keys, start typing. The letters go into the search field, so you never lose a search to the list's own type-select.

## The editor header

A bar above the editor shows the open note's folder and title. Click the title to rename the note.

On the right are three buttons for the editor's modes, Editor, Split and Preview, which match ⌘1, ⌘2 and ⌘3. Each button's tooltip shows its name and keys. See [Read the preview](preview.md).

The ⋯ button opens the note menu, which acts on the open note: Pin Note, Rename…, Reveal in Finder, Copy as HTML, Share…, [Export…](export.md#export-a-note), Print…, Enter Full Screen and Move to Trash. You can add other commands to it and hide the ones you never use. See [Settings](settings.md#menus).

Banners about the open note, such as a [read-only note](safety.md#notes-you-can-read-but-not-edit) or a save that failed, sit under the header.

## Tabs

When you open two or more notes in tabs, a row of tabs appears at the top of the editor. See [Tabs, layouts and the reference note](tabs-and-layouts.md).

## The footer

The editor's footer shows:

- The heading path, the headings the caret sits under. Click one to go to it.
- The word count, character count and reading time, for the note or for the selection.
- How many notes link to this one, or mention it. Click to list them. See [Links and wikilinks](links.md#see-which-notes-link-here).
- In a calculation, the total of its answers. See [Math in notes](calc.md#add-up-totals).
- When a [coding agent](agents.md#review-what-an-agent-proposes) has proposed edits, how many wait for you.

## The command palette

Margin has no menu bar of its own while you work, so every command lives in the command palette.

1. Press ⇧⌘P.
2. Type part of a command's name. The palette ignores case and accents, and lists a title that matches exactly first, then titles that start with what you typed, then the rest.
3. Use ↑ and ↓ to choose a command, and press Return to run it.

Each row shows the command's keys, if it has any. Press Esc to close the palette and go back to where you were.

## The shortcut sheet

Press ⌘/ to see every key Margin binds, grouped as Note, View, Window, Edit, Search field, Format, Blocks, Lists, Links, Find and Margin. In a full-screen window the groups spread into three columns. Press Esc or ⌘/ again, click Done, or click outside the sheet to close it. See [Keyboard shortcuts](keyboard-shortcuts.md).

## Notices

Margin tells you what it did, or why it could not, in a short notice. A notice stays for 6 seconds. A notice with an Undo button, such as the one after you move a note to the Trash, stays for 8.

## Use Margin with the keyboard and VoiceOver

You can do everything in Margin from the keyboard.

- The control with the keys shows a brighter neutral surface, never a colored ring.
- The caret's line stays above the footer, the chosen row in a list stays in view, and a find match stays below the find bar.
- Every control has a VoiceOver label.
- Text meets the WCAG 2.2 AA contrast ratio of 4.5 to 1, and every button, tab and menu item in the editor is at least 24 by 24 pixels.

To move a block without dragging, see [Write and edit](editor.md#drag-a-block).

## See also

- [Open and close Margin's window](panel.md), to open, keep on top, resize and fill the screen with the window
- [Write and edit](editor.md), for typing, selecting and moving text in the editor
- [Keyboard shortcuts](keyboard-shortcuts.md), for every key the shortcut sheet lists, and how to change one
