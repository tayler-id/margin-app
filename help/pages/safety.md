---
title: How Margin keeps your notes safe
section: Notes
order: 4
summary: Learn how Margin saves, handles edits from other apps, and brings notes back from snapshots and backups.
---

# How Margin keeps your notes safe

Margin saves as you type and never writes a file you did not change. It keeps two kinds of history outside your [notes folder](notes-folder.md): a snapshot of each note as you edit it, and an hourly backup of the whole folder.

## How Margin saves

There is no save button. Margin saves the open note 400 ms after you stop typing, and at least every 3 seconds while you keep typing. It also saves before the window closes, before you switch notes, before the Mac sleeps and before Margin quits.

Opening, reading, scrolling and switching notes never write a file. A note you open and close without an edit stays byte for byte as it was.

## How Margin writes a file

Margin writes the new text to a temporary file in the same folder and then swaps it in, so a note is never left half written. The swap keeps the file's creation date, Finder tags and extended attributes, and iCloud Drive sees every read and write.

Each note keeps its own shape. Margin saves a file in the encoding it had, with the same line endings and the same last line. A file that mixes line endings takes the one it uses most, on your first real edit.

## Notes you can read but not edit

Margin edits UTF-8 files, with or without a byte order mark, and UTF-16 files with one. Any other file opens read-only, with a banner that says why, so Margin never saves a file it could damage. You can still read, search and copy it.

## When another app changes a note

Margin watches the notes folder. When another app changes the note you have open:

- If you have no unsaved changes, the new text appears in place, and your caret and scroll stay where they were.
- If you have unsaved changes, Margin first writes the other app's version beside the note as `Title (conflict 2026-11-14 0930).md`, then saves your text to the note. A notice names the conflict copy.

Margin also checks the file on disk before every save, so an edit that lands a moment before a save still gets its conflict copy. A note renamed in Finder stays open under its new name.

## When a note is deleted on disk

If another app deletes the note you have open, its text stays in the editor with a "Deleted on disk" banner. Type anything, and Margin writes the file again. If the file comes back on its own, the banner goes away.

## Notes in iCloud Drive

A note that iCloud has not downloaded to this Mac still shows in the list under its own name. When you open it, Margin asks iCloud for it and shows "Margin is downloading this note from iCloud." The note opens read-only until the file arrives, then shows its text. If iCloud refuses, the banner reads "iCloud would not download this note."

## Snapshots

Each time Margin saves a note, it checks the note's newest snapshot. If that is more than 10 minutes old, Margin copies the version on disk into `~/Library/Application Support/Margin/Snapshots/` before writing. Margin keeps snapshots for 7 days, separately for each notes folder.

A snapshot of an [encrypted note](encrypted-notes.md) holds its age file, never its words, and opens through the key like the note.

To see the files, choose Browse Snapshots… from the [status item's menu](panel.md#use-the-status-items-menu). Finder opens the snapshot folder.

## Compare a note with a snapshot

1. Press ⇧⌘P and choose Compare with Snapshot….
2. Choose a snapshot, such as Today 09:15, and press Return.

A panel above the editor shows what changed since then, word by word. Its summary reads something like "1 changed, 1 added, 1 removed, 1 moved", or "No changes since this snapshot".

- Removed words are struck through in grey.
- Added words are underlined in heavier type.
- A [section you moved](outline-and-sections.md#move-a-section) shows "Moved here" where it went, and a line such as "Pricing moved down" where it was.
- Runs of blocks that did not change fold to one line, such as "3 blocks the same".

Click a block to put the caret there. Press Esc, click Done or edit the note to close the panel.

## Restore a section from a snapshot

You can bring back one section and leave the rest of the note as it is.

1. Put the caret in a section under a heading.
2. Press ⇧⌘P and choose Restore Section from Snapshot….
3. Choose a snapshot. Under it, Margin shows that snapshot's version of the section, up to 12 lines.
4. Press Return.

Margin replaces only the caret's section and says, for example, "Restored Light from Today 09:15". Press ⌘Z to undo it. If the snapshot has no section with that heading, the list says "No section Light in this snapshot." If the section has not changed, it says "Same as now."

## Backups

Margin backs up the whole notes folder into `~/Library/Application Support/Margin/Backups/`, apart from your folder and from any sync service. It makes the first backup five minutes after it opens the folder, then one each hour when a file has changed.

- Hidden files and folders, such as `.git` and `.obsidian`, stay out.
- A file that iCloud has not downloaded to this Mac stays out, and the backup records its name.
- On an APFS disk, a backup shares unchanged files with earlier ones, so it takes room only for the files that changed.

Margin keeps the newest backup of each hour for 24 hours, of each day for 14 days, of each week for 26 weeks, and of each month after that.

To back up right now, choose Back Up Now from the status item's menu. Margin says how many files it copied, such as "Backed up 412 files." An hourly backup says nothing unless it fails.

## Restore from a backup

1. Choose Browse Backups… from the status item's menu or the [command palette](window-tour.md#the-command-palette). The list shows each backup by its time and number of files, such as Today 10:30 and 412 files.
2. Choose a backup and press Return. Margin lists that backup's notes, each marked Same as now, Changed since, or No longer in the folder.
3. Choose a note and press Return.

A restore never overwrites anything. A note that is no longer in the folder goes back to its old path. A note that has changed comes back beside the current one, named like `Plan (backup 2026-11-14 10.30).md`. Press ⌥↩ on a backup to show its folder in Finder.

To restore a missing image or attachment from a backup, see [Images and attachments](images.md#restore-a-missing-attachment).

## If a save fails

If Margin cannot write a note, a "Could not save" banner shows the reason. Your text stays in the editor, and Margin tries again at the next save. The banner goes away once a save works.

## Good to know

- For history beyond snapshots and backups, use Time Machine or git.
- Moving a note to the Trash is undoable during the session. See [Rename, delete and organize notes](manage-notes.md#move-a-note-to-the-trash).

## See also

- [Troubleshooting](troubleshooting.md), for what each banner means and what to do about it
- [Privacy and network use](privacy.md), for every file Margin keeps in Application Support
- [Install Margin](install.md), to keep or remove snapshots and backups when you uninstall
