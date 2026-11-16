---
title: Open and close the panel
section: Get started
order: 3
summary: Open Margin from the menu bar or a hotkey, pin it open, resize it, and fill the screen with it.
---

# Open and close the panel

Margin's window is a panel that drops down from the menu bar. It opens over whatever app you are in, on every Space and over full-screen apps, and gets out of the way when you click elsewhere.

## Open the panel

- Click the Margin icon in the menu bar. The panel opens under the icon, on the display whose menu bar you clicked.
- Press ⌃⌥N in any app. The panel opens on the screen that holds the pointer.
- Click Margin's icon in the Dock, in Margin 0.1.6 and later. To keep Margin in the menu bar alone, turn off Show Margin in the Dock in [Settings](settings.md#startup-and-the-panel).

The panel opens with the [search field](find-and-create.md#search-your-notes) ready for typing and the last note you had open on show. Margin also comes to the front, so [dictation, the emoji picker and Writing Tools](editor.md#type-in-any-language) work in the panel.

## Change the global shortcut

1. Press ⌘, to open [Settings](settings.md#startup-and-the-panel).
2. Click the Global hotkey recorder and press the chord you want.

The hints in an empty notes folder show the new chord from then on.

## Close the panel

Do any of these:

- Press Esc.
- Press ⌘W.
- Click anywhere outside the panel.
- Press the global shortcut, or click the menu bar icon, again.

When you close the panel, Margin saves the open note and returns you to the app you were in.

Esc closes whatever sits on top first. It clears text in the search field, then closes the [find bar](find-and-replace.md#find-text-in-a-note), the [outline](outline-and-sections.md#open-the-outline), the `[[` completion list or the shortcut sheet, ends a [snippet's fields](slash-menu.md#fill-in-a-snippets-fields), and removes the marks Find References left. Once nothing is left to close, Esc closes the panel.

## Keep the panel open

Press ⌃⌘P, or click the pin glyph at the right end of the search field. The glyph fills in while the panel is pinned.

A pinned panel stays open when you click in other apps. Esc, ⌘W, the global shortcut or the menu bar icon still close it. Press ⌃⌘P again to unpin.

## Resize the panel

Drag either bottom corner of the panel. Margin remembers the size for next time.

You can also change the size without dragging. Open the command palette with ⇧⌘P and choose one of these:

| Command | What it does |
| --- | --- |
| Larger Panel | Makes the panel 80 points wider and taller |
| Smaller Panel | Makes the panel 80 points narrower and shorter |
| Default Panel Size | Sets the panel to 760 by 540 points |

The panel is never smaller than 480 by 360 points or larger than its screen. It keeps its top edge and its center as it grows and shrinks.

## Fill the screen

Press ⇧⌘F, ⌃⌘F or Globe-F, or choose Enter Full Screen from the note menu (⋯) in the editor header. The panel fills its screen, and the text fills the width, with no line width limit. Press the same keys again, or choose Exit Full Screen, to put the panel back.

When you close a full-screen panel, it opens next time at the size it had before.

## Use the status item's menu

Right-click the Margin icon in the menu bar to see these commands:

- New Note
- Open Notes Folder in Finder
- Browse Snapshots…
- Browse Backups…
- Back Up Now
- Settings…
- Launch at Login
- Quit Margin

See [How Margin keeps your notes safe](safety.md) for snapshots and backups.

## Start Margin at login

Choose Launch at Login in the status item's menu, or turn it on in Settings. Margin turns it on once, the first time you open it from the Applications folder.

## Quit Margin

Press ⌘Q while the panel is open, or choose Quit Margin from the status item's menu. Margin finishes saving the open note before it quits.

## Good to know

- The panel opens on every Space and over apps in full screen.
- The panel sits on the system's glass material and follows the system's [light or dark appearance](appearance.md).
- It fades in over 0.15 seconds and out over 0.12 seconds with a short slide. The [format bar](formatting.md#use-the-format-bar), the slash menu and the empty folder's hints fade in too. Turn on Reduce Motion in System Settings to skip every fade.
- Margin's release builds must meet a set of speed budgets. The panel shows within 50 ms of a click, Margin is ready within 600 ms of launch, a 10 MB note opens in 300 ms, and search answers within 10 ms a keystroke across 5,000 notes.
- Margin has no menu bar of its own while you work. Every menu command is in the command palette, ⇧⌘P. See [A tour of the window](window-tour.md#the-command-palette).

## See also

- [A tour of the window](window-tour.md), for the parts of the panel and the command palette
- [Keyboard shortcuts](keyboard-shortcuts.md), for every key, and how to change one
- [Tabs, layouts and the reference note](tabs-and-layouts.md), to save the panel's size and columns as a layout
- [Troubleshooting](troubleshooting.md), when the panel will not close or Launch at Login stays off
