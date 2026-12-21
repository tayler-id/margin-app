---
title: Rename, delete and organize notes
section: Notes
order: 2
summary: Rename and delete notes, pin the ones you use most, scope the list to a folder, and merge notes.
---

# Rename, delete and organize notes

Margin's note list is your folder of Markdown files, newest first. Rename a note and Margin renames its file and offers to fix the [links](links.md) to it. Delete a note and it goes to the Trash, where you can get it back.

## Rename a note

1. Select the note and press ⌘R. You can also double-click it in the list, or click its title in the [editor header](window-tour.md#the-editor-header).
2. The title appears in the search field. Edit it and press Return. Press Esc to keep the old name.

When other notes link to the old title, Margin says how many links will change and asks before it changes any of them. Updated links keep what they had:

- A wikilink keeps its heading, its alias and its embed mark.
- A relative `.md` link keeps its folder, its fragment and its encoding.
- A link inside code stays as written.

The new name follows the same rules as a new note's. See [Find and create notes](find-and-create.md#create-a-note).

## Move a note to the Trash

1. Select the note in the list.
2. Press ⌘⌫ while the list or the search field has the keys.

The file goes to the macOS Trash. A notice reads `Moved "Title" to Trash` with an Undo button for 8 seconds. ⌘Z in the list also brings the note back.

You can also choose Move to Trash from the note menu (⋯) or from a row's right-click menu. In the editor, ⌘⌫ keeps its text meaning and deletes to the start of the line. With no row selected in the list, ⌘⌫ does nothing.

## Pin a note to the top

Select a note and press ⌥⌘P, or choose Pin Note from the note menu (⋯) or the row's right-click menu. The note moves to a Pinned section at the top of the list and shows a pin beside its time. Press ⌥⌘P again to unpin it.

Pins change nothing in the note's file. Margin keeps them in its own [Application Support folder](privacy.md#where-margin-keeps-its-files), and a pin follows a note you rename or move inside Margin. Pins do not change the order of search results.

## Browse notes by date

With the search field empty, the list shows every note, newest first, in sections: Pinned, Today, Yesterday, Previous 7 Days, Previous 30 Days, each earlier month of this year, and each earlier year. A search shows one list in ranked order with no sections.

## Scope the list to a folder

The folder menu sits above the list and reads All Notes until you choose a folder.

1. Click the folder menu.
2. Choose a folder. The list and search now cover that folder and the folders inside it.

New notes go into the folder you chose. Choose All Notes to see every note again. The All Notes item shows the path of your [notes folder](notes-folder.md), and the menu ends with Show Notes Folder in Finder. Saved searches also appear in this menu. See [Tags, properties and bases](properties-and-bases.md#use-a-base-as-a-saved-search).

## Show the folder column

Press ⌃⌘S to show a column of folders to the left of the note list. It holds All Notes and each folder that holds a note, nested under its parent, with a disclosure triangle to open and close each one. Click a folder to scope the list to it, the same as the folder menu. Press ⌃⌘S again to hide the column. Margin remembers whether it shows.

## Show or hide the note list

Press ⌘\ to hide the list and give the editor the whole panel. Press it again to bring the list back.

## Use a row's menu

Right-click or Control-click a row in the list for these commands, which act on that row and not on the open note:

- Pin Note
- Rename…
- Reveal in Finder
- Copy Wikilink
- Move to Trash

Copy Wikilink copies `[[Title]]`, or `[[folder/Title]]` when another note has the same title.

## Show a note in Finder

Press ⇧⌘R, or choose Reveal in Finder from the note menu (⋯). Finder opens with the note's file selected.

## Go back and forward

Press ⌘[ to go back to the note you had open before, and ⌘] to go forward again. Margin remembers the notes you opened since it started.

## Merge a note into another

In Margin 0.1.7 and later, Merge Note Into… adds the open note's text to the end of another note, moves the open note to the Trash, and points every link at the note that remains.

1. Open the note you want to merge away.
2. Press ⇧⌘P and choose Merge Note Into….
3. Choose the note to merge into.
4. Read the sheet, such as "Merge Harbour into Plan". It says how many links in how many notes will change. Click Merge.

The chosen note gets its own text, a blank line, and then the open note's text. Margin opens it, and [tabs](tabs-and-layouts.md), the reference pane and Back now lead to it. Each link to the merged note, in any note, now points at the chosen note and keeps its heading, alias and embed mark. Margin takes a [snapshot](safety.md#snapshots) before it writes.

If either note opens read-only, could not be read, or changed on disk meanwhile, Margin leaves both notes as they were and says why.

To split a section out into a note of its own, see [Outline, headings and sections](outline-and-sections.md#move-a-section-to-a-new-note).

## See also

- [Find and create notes](find-and-create.md), to search the list and make new notes
- [Links and wikilinks](links.md), to see which notes link to a note and fix broken links
- [Outline, headings and sections](outline-and-sections.md), to split a section into a note of its own
- [How Margin keeps your notes safe](safety.md), for snapshots, backups and edits from other apps
