---
title: Troubleshooting
section: Reference
order: 4
summary: Fix common problems with saving, missing notes, shortcuts, images, settings files and agents.
---

# Troubleshooting

Find the message you see, or the problem you have, and follow the steps.

## A banner says "Could not save"

Margin could not write the note, and the banner gives the reason. Your text is safe in the editor, and Margin tries again at the next save.

1. Check that the notes folder still exists and that you can write to it, for example in Finder.
2. Check that the disk has free space.
3. Type a character to make Margin save again.

## A note opens but cannot be edited

Margin opens a note read-only when its encoding is not UTF-8 or UTF-16 with a byte order mark, so it never saves a file it could damage. The banner says why. To edit the note in Margin, save it as UTF-8 in another app.

A note still downloading from iCloud also opens read-only until the file arrives. If the banner says "iCloud would not download this note.", iCloud refused the request. Open the note again later.

## A banner says "Deleted on disk"

Another app or Finder deleted the note while it was open. Its text is still in the editor. Type anything and Margin writes the file again. If you meant to delete it, open another note.

## A file named "conflict" appeared beside a note

Another app changed the note while you had unsaved changes. Margin saved the other app's version as `Title (conflict 2026-11-14 0930).md`, then saved your text to the note. Compare the two, keep what you need, and move the conflict copy to the Trash. See [How Margin keeps your notes safe](safety.md#when-another-app-changes-a-note).

## A note is missing from the list

- Check the [folder menu](manage-notes.md#scope-the-list-to-a-folder) above the list. If it shows a folder or a saved search, choose All Notes.
- Check the file's extension. Margin lists `.md`, `.markdown` and `.base` files, and the [extras you turn on in Settings](notes-folder.md#which-files-margin-lists).
- Check the file's folder. Margin skips hidden folders, `node_modules` and the attachments folder.

## Margin's icon is not in the menu bar

Press ⌃⌥N, or click Margin's icon in the Dock in Margin 0.1.6 and later. If Margin's window opens, Margin is running and macOS is hiding its menu bar icon.

1. Open System Settings, choose Menu Bar, and find Margin under Allow in the Menu Bar. Turn it on.
2. If Margin is not in that list, quit it and open it again. In Activity Monitor, select Margin and click the stop button, then press ⌘Space, type Margin and press Return. Look at the list again.
3. If Margin is on and the icon still does not show, it is behind the notch. On a Mac with a notch, icons that do not fit to the right of the notch go under it. Quit a few other menu bar apps, or choose More Space in System Settings under Displays.
4. If you use Bartender, Ice or another menu bar manager, look in its hidden section.

If ⌃⌥N does nothing, Margin is not running. Open it with ⌘Space as in step 2.

## A shortcut does nothing

- In the editor, macOS's text system keeps some keys for itself, and they keep their macOS meaning. The [Shortcuts pane](settings.md#shortcuts) in Settings says when a key is taken.
- Two commands may share a key. The Shortcuts pane names both.
- If you edited `keybindings.json` by hand and it has a mistake, Margin uses the default keys and the Shortcuts pane shows the reason.

See [Keyboard shortcuts](keyboard-shortcuts.md).

## The window stays above other apps

In Margin 0.1.8 and later, a click elsewhere never closes the window, and only its close button or ⌘W does. When it also stays above other apps' windows, it is [kept on top](panel.md#keep-the-window-on-top). Press ⌃⌘P or click the pin glyph to let other windows cover it.

## Launch at Login did not turn on

macOS may hold the request until you approve it. Open System Settings, go to General and then Login Items, and allow Margin.

## An image shows "Image not found"

- The file is not at the path the link names. Run [Note Health](links.md#fix-broken-links) to list missing images, and click Restore if a backup holds the file. See [Images and attachments](images.md#restore-a-missing-attachment).
- The path climbs out of the notes folder. The preview loads images only from inside it.
- The image is on the web and Load remote images is off in Settings.

## A diagram shows as code

A [Mermaid block](preview.md#draw-diagrams) longer than 50,000 characters shows as code, with a line that says why. Split the diagram into smaller ones. A note's [schema diagram](schema-blocks.md#see-the-diagram) past 150 tables shows "This schema is too large to draw as a diagram."

## A search says "Invalid pattern" or "Pattern took too long"

A term between slashes is a regular expression. Invalid pattern means it does not compile. Pattern took too long means it ran longer than one second. Fix the pattern, or remove the slashes to search for the words. See [Find and create notes](find-and-create.md#search-with-a-pattern).

## A notice says Margin could not use a .margin file

Margin names the file and the fault, such as "Margin could not use .margin/snippets.json. Snippet 2 needs a name." Until you fix it:

- A bad `.margin/snippets.json` leaves only the built-in snippets.
- A bad `.margin/schema.json` keeps the default naming and column groups. Choose Open Schema Settings in the palette to open the file and fix it.
- A bad `.margin/ai.json` pauses AI for the folder, since it may be what keeps a note out.

Margin reads each file again as soon as you save it.

## Saved layouts or custom shortcuts disappeared

Margin keeps both in its [Application Support folder](privacy.md#where-margin-keeps-its-files).

- If Margin cannot read `layouts.json`, it moves the file aside as `layouts.json.bad`.
- If `keybindings.json` has a mistake, Margin uses the default keys. Before Settings writes a new file, it moves the old one aside as `keybindings.json.bad`.

Open the `.bad` file to recover your work by hand.

## An agent cannot reach Margin

- Turn on Agents in Settings. The `margin` command says so when it is off.
- If the Agents pane says the connection could not open, quit and reopen Margin.
- Check that the note the agent wants is not kept out of AI. Such notes answer as missing.

See [Connect a coding agent](agents.md).

## A plugin stopped working

If a plugin does not answer within 2 seconds, Margin restarts it. If Settings lists the plugin with a reason, fix its manifest. See [Plugins, macros and hooks](plugins.md).

## Switching notes folders failed

If the open note does not finish closing within 2 seconds, Margin keeps the current folder and says so. Try again.

## See also

- [How Margin keeps your notes safe](safety.md), for how saving, conflict copies and backups work
- [Set up your notes folder](notes-folder.md), for which files Margin lists and the `.margin` files it reads
- [Settings](settings.md), for every setting and its default
