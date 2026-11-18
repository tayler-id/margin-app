---
title: Install Margin
section: Get started
order: 1
summary: Install Margin with Homebrew, open it for the first time, and keep it up to date.
---

# Install Margin

Margin is a Markdown notebook that lives in the macOS menu bar. You install it with Homebrew, open it once, and pick the folder your notes live in. After that, one click or one key opens it from any app.

## Check what you need

- A Mac with macOS 26 or later.
- [Homebrew](https://brew.sh).

Margin is signed with a Developer ID and notarized by Apple.

## Install with Homebrew

1. Open Terminal.
2. Add Margin's tap:

   ```sh
   brew tap tayler-id/margin
   ```

3. Trust the tap:

   ```sh
   brew trust tayler-id/margin
   ```

4. Install the app:

   ```sh
   brew install --cask margin
   ```

Homebrew puts Margin in your Applications folder and the `margin` command on your PATH. Coding agents use that command to search and read your notes. See [Connect a coding agent](agents.md).

## Open Margin for the first time

Homebrew installs Margin but does not open it, so nothing shows until you open it once. From Margin 0.1.6 it has a Dock icon too, which opens the panel.

1. Press ⌘Space, type Margin and press Return, or open Margin from the Applications folder. If macOS says Margin was downloaded from the internet, click Open.
2. Margin 0.1.8 and later open [their window](panel.md#open-the-window) in the middle of the screen by themselves, and 0.1.5 to 0.1.7 drop their panel down from the menu bar. In 0.1.4, click Margin's icon in the menu bar, or press ⌃⌥N.
3. Margin asks for a notes folder inside the panel and suggests `~/Documents/Margin`. Confirm it, or choose another folder. See [Set up your notes folder](notes-folder.md).

To read this guide inside Margin, choose Margin Help in the status item's menu, the panel's ⋯ menu or the [command palette](window-tour.md#the-command-palette), in Margin 0.1.5 and later. Its Open in Browser button shows the same page on this site.

If you cannot see Margin's icon in the menu bar, press ⌃⌥N, which opens Margin from any app, and see [Margin's icon is not in the menu bar](troubleshooting.md#margins-icon-is-not-in-the-menu-bar).

The first time you open Margin from the Applications folder, it turns on Launch at Login. If macOS holds the request for approval, Margin tells you to allow it in System Settings, under General and then Login Items. If you turn Launch at Login off later, in [Settings](settings.md#startup-and-the-panel) or in the status item's menu, it stays off.

## Update Margin

From Margin 0.1.6, Margin checks once a day for a new version. When one is ready, a purple Update to button shows in the title bar of Margin's window, beside the version, in Margin 0.1.8 and later, and at the top of Margin's menu in the menu bar. In 0.1.6 and 0.1.7 the button is in the editor's footer. Click it, and Margin shows what changed and installs the new version, after it checks that Apple notarized the download and that you signed it. Choose Check for Updates… in the same menu to look now. To stop the daily check, turn off Check for updates once a day in [Settings](settings.md#startup-and-the-panel). See [Privacy and network use](privacy.md#when-margin-goes-online).

The button shows only while a newer version waits, so the newest version has none. To see which version you have, look at the title bar of Margin's window in 0.1.8 and later, or choose About Margin in Margin's menu, in the menu bar or the status item's menu, in 0.1.7 and later. In 0.1.6, select Margin in the Applications folder and press ⌘I.

Margin 0.1.5 and earlier have no update button. Run `brew upgrade --cask margin` in Terminal, and Homebrew installs the new version.

## Uninstall Margin

- To remove the app, run `brew uninstall --cask margin`. Homebrew quits Margin first if it is running.
- To also remove Margin's own data, run `brew uninstall --zap --cask margin`. This moves Margin's Application Support folder, its caches, its preferences and its WebKit data to the Trash.

Your notes folder stays where it is either way. Margin keeps its [snapshots and backups](safety.md#backups) in the Application Support folder, so `--zap` moves those to the Trash too. Copy them somewhere else first if you want to keep them.

## See also

- [Set up your notes folder](notes-folder.md), to choose the folder Margin reads and which files it lists
- [Open and close Margin's window](panel.md), to open, keep on top, resize and close the window
- [A tour of the window](window-tour.md), for the search field, the note list, the editor and the command palette
