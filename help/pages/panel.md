---
title: Open and close Margin's window
section: Get started
order: 3
summary: Open Margin's window from the menu bar, a hotkey, the Dock or Finder, keep it on top, resize it, and fill the screen with it.
---

# Open and close Margin's window

In Margin 0.1.8 and later, Margin opens as a window in the middle of the screen, and it stays open until you close it. Margin 0.1.7 and earlier drop a panel down from the menu bar instead, which closes when you click elsewhere or press Esc.

## Open the window

Do any of these:

- Click the Margin icon in the menu bar.
- Press ⌃⌥N in any app.
- Click Margin's icon in the Dock. To keep Margin in the menu bar alone, turn off Show Margin in the Dock in [Settings](settings.md#startup-and-the-panel).
- Open Margin from the Applications folder or Finder.

The window opens where macOS opens a new window, centered across the screen that holds the pointer and a little above the middle, with the [search field](find-and-create.md#search-your-notes) ready for typing and the last note you had open on show. When the window is open already, each of these brings it to the front where you left it, and back from the Dock where it was if you minimized it. None of them closes it.

While the window is in front, Margin is the active app. Its menus, Margin, Edit, Note, View, Window and Help, show at the left of the menu bar, and [dictation, the emoji picker and Writing Tools](editor.md#type-in-any-language) work in the window.

When Margin starts at login, it waits in the menu bar and opens no window.

## Change the global shortcut

1. Press ⌘, to open [Settings](settings.md#startup-and-the-panel).
2. Click the Global hotkey recorder and press the chord you want.

The hints in an empty notes folder show the new chord from then on.

## Close the window

Click the close button at the window's top left, or press ⌘W. Margin saves the open note and returns you to the app you were in.

Esc never closes the window. It clears text in the search field, closes the [find bar](find-and-replace.md#find-text-in-a-note), the [outline](outline-and-sections.md#open-the-outline), the `[[` completion list or the shortcut sheet, ends a [snippet's fields](slash-menu.md#fill-in-a-snippets-fields), and removes the marks Find References left. A click in another app leaves the window open behind it.

## Minimize the window

Press ⌘M, choose Minimize from the Window menu, or click the yellow button at the window's top left. The window goes into the Dock. ⌃⌥N, the menu bar icon or Margin's Dock icon brings it back where it was.

## Keep the window on top

Press ⌃⌘P, choose Keep on Top from the Window menu, or click the pin glyph at the right end of the search field. The window stays above other apps' windows, and the glyph fills in. Press ⌃⌘P again to let other windows cover it.

## Resize the window

Drag any edge or corner of the window. Margin remembers the size for next time.

You can also change the size without dragging. Open the command palette with ⇧⌘P and choose one of these:

| Command | What it does |
| --- | --- |
| Larger Panel | Makes the window 80 points wider and taller |
| Smaller Panel | Makes the window 80 points narrower and shorter |
| Default Panel Size | Sets the window to 760 by 540 points |

The window is never smaller than 480 by 360 points or larger than its screen. It keeps its top edge and its center as it grows and shrinks.

## Fill the screen

Press ⇧⌘F, ⌃⌘F or Globe-F, click the green button at the window's top left, or choose Enter Full Screen from the note menu (⋯) in the editor header. The window fills its screen, and the text fills the width, with no line width limit. Press the same keys again, or choose Exit Full Screen, to put the window back.

When you close a full-screen window, it opens next time at the size it had before.

## See the version and update

The right end of the title bar shows the version you have. When a new version is ready, a purple Update to button shows beside it. Click it to see what changed and install. See [Install Margin](install.md#update-margin).

## Use the status item's menu

Right-click the Margin icon in the menu bar to see these commands:

- New Note
- Open Notes Folder in Finder
- Browse Snapshots…
- Browse Backups…
- Back Up Now
- Settings…
- Launch at Login
- Margin Help
- About Margin
- Check for Updates…
- Quit Margin

While a new version waits, Update to leads the menu. See [How Margin keeps your notes safe](safety.md) for snapshots and backups.

## Start Margin at login

Choose Launch at Login in the status item's menu, or turn it on in Settings. Margin turns it on once, the first time you open it from the Applications folder.

## Quit Margin

Press ⌘Q while Margin's window is in front, or choose Quit Margin from the status item's menu. Margin finishes saving the open note before it quits.

## Good to know

- The window sits among your other windows, comes to the Space you are on, and opens over apps in full screen.
- The window sits on the system's glass material and follows the system's [light or dark appearance](appearance.md).
- It fades in over 0.15 seconds and out over 0.12 seconds with a short slide. The [format bar](formatting.md#use-the-format-bar), the slash menu and the empty folder's hints fade in too. Turn on Reduce Motion in System Settings to skip every fade.
- Margin's release builds must meet a set of speed budgets. The window shows within 50 ms of a click, Margin is ready within 600 ms of launch, a 10 MB note opens in 300 ms, and search answers within 10 ms a keystroke across 5,000 notes.
- Every menu command is in the command palette too, ⇧⌘P. See [A tour of the window](window-tour.md#the-command-palette).

## See also

- [A tour of the window](window-tour.md), for the parts of the window and the command palette
- [Keyboard shortcuts](keyboard-shortcuts.md), for every key, and how to change one
- [Tabs, layouts and the reference note](tabs-and-layouts.md), to save the window's size and columns as a layout
- [Troubleshooting](troubleshooting.md), when Margin's icon is missing or Launch at Login stays off
