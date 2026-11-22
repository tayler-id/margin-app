---
title: Set up your notes folder
section: Get started
order: 2
summary: Choose the folder Margin reads, decide which files it lists, and set where pasted images go.
---

# Set up your notes folder

Every note in Margin is a plain Markdown file in one folder you choose. Margin reads and writes those files in place and keeps no database of its own, so Obsidian, git, iCloud Drive and any other editor keep working on the same files.

## Choose a folder on first run

The first time you open the panel, Margin asks for a notes folder inside the panel.

1. Accept the suggested folder, `~/Documents/Margin`, or choose another one.
2. Confirm. Margin creates the folder if it does not exist.

An empty folder shows "No notes yet" with three hints: the panel hotkey, ⌘/ for every shortcut, and ⌘, for [Settings](settings.md#notes-folder-and-files). Margin writes no welcome note. Type a title in the search field and press Return to make your first note.

## Change the folder

1. Press ⌘, to open Settings.
2. Next to Notes folder, click Choose… and pick a folder.

Click Show in Finder beside it to open the folder. You can also open it from the status item's menu with Open Notes Folder in Finder, or from the end of the [folder menu](manage-notes.md#scope-the-list-to-a-folder) above the note list with Show Notes Folder in Finder.

## Work in several folders

Each folder you choose as the notes folder becomes a workspace, and Margin remembers it. Switch between them from any of these:

- The Workspace submenu in the status item's menu.
- The Workspaces section of the [folder menu](manage-notes.md#scope-the-list-to-a-folder) above the note list.
- Switch Workspace… in the palette. The list opens on the workspace you were in before this one, so Return goes back to it.

The open workspace has a checkmark. Choosing another saves the open note, opens that folder and opens the note you last had open there. Add Workspace…, in each of those menus and in the Margin menu, picks a folder and opens it.

Each folder keeps its own pins, layouts, snapshots, backups and search index, and its `.margin` rules. Settings such as the font and the AI provider are the same in every workspace.

To jump straight to a workspace from any app, give it a hotkey in Settings, Shortcuts, under Workspaces. Pressing it brings Margin's window to the front in that workspace. Margin refuses a hotkey that the window's own hotkey or another workspace already has, and says which.

To rename a workspace or take it off the list, open Settings, General. Remove leaves the folder and its notes where they are. The open workspace says Open now, and its Remove is off until you switch to another. A folder Margin cannot find, such as one on a drive that is not connected, shows Missing, and choosing it says so and keeps you where you are.

To sync notes between Macs, choose a folder that a sync service already syncs, such as one in iCloud Drive. Margin has no sync service of its own.

## Which files Margin lists

Margin lists `.md`, `.markdown` and `.base` files, including those in subfolders. A note in a subfolder shows its folder path in the list.

To list more kinds of file, open Settings and turn on any of the extra extensions: `.mdx`, `.rmd`, `.qmd` and `.txt`.

Margin passes over:

- Hidden folders, including `.git`, `.obsidian` and `.trash`.
- `node_modules` folders.
- The attachments folder.

A note's file name is its title. The note "Groceries" is the file `Groceries.md`.

## Set the attachments folder

Margin saves [pasted and dropped images](images.md#add-an-image), and the originals of [imported documents](import.md), in an attachments folder. The default is `attachments/` at the top of the notes folder.

To change it, open Settings and type a new name under Attachments folder name. Margin refuses a name that a folder of notes already has, because the list leaves the attachments folder's files out.

## Files Margin keeps in the .margin folder

Some features read settings from a hidden `.margin` folder inside your notes folder. Because these files live with your notes, they travel with them when you sync or copy the folder. Each file is optional.

| File or folder | What it holds |
| --- | --- |
| `.margin/ai.md` | Audience, terms and style for every AI run. See [AI in a note](ai.md#set-rules-for-a-folder). |
| `.margin/ai.json` | Folders and notes kept out of AI and away from agents. |
| `.margin/commands/` | Your saved AI commands. |
| `.margin/authorship/` | The record of AI text you accepted. Margin writes it. |
| `.margin/templates/` | Your note templates. See [Slash menu, snippets and templates](slash-menu.md#add-your-own-templates). |
| `.margin/snippets.json` | Your snippets. |
| `.margin/schema.json` | Naming conventions and column groups for SQL. Open Schema Settings in the command palette opens it, and writes it with the defaults when it is missing. See [SQL schema blocks](schema-blocks.md#set-naming-conventions-and-column-groups). |
| `.margin/themes/` | Your editor themes, one CSS file each. See [Themes and writing comfort](appearance.md#make-your-own-theme). |
| `.margin/export/` | Your export templates, one CSS file each. See [Export, print and share](export.md#use-an-export-template). |
| `.margin/frontmatter.json` | Which JSON Schema checks which notes' front matter. See [Check a note](checks.md#check-front-matter-against-a-schema). |
| `.margin/plugins/` | Plugins, one folder each. See [Plugins, macros and hooks](plugins.md). |
| `.margin/macros/` | Recorded macros. |
| `.margin/hooks.json` | Commands to run when a note saves or opens. |

Margin keeps everything else, such as pins, layouts, snapshots and backups, in `~/Library/Application Support/Margin/`, outside your notes. See [Privacy and network use](privacy.md#where-margin-keeps-its-files).

## See also

- [How Margin keeps your notes safe](safety.md), for how Margin saves the folder's files and backs them up
- [Find and create notes](find-and-create.md), to search the folder and add notes to it
- [Open and close Margin's window](panel.md), to open the window from any app with its hotkey
