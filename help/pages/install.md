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
2. Margin 0.1.5 and later drop the [panel](panel.md#open-the-panel) down by themselves. In 0.1.4, click Margin's icon in the menu bar, or press ⌃⌥N.
3. Margin asks for a notes folder inside the panel and suggests `~/Documents/Margin`. Confirm it, or choose another folder. See [Set up your notes folder](notes-folder.md).

To read this guide inside Margin, choose Margin Help in the status item's menu, the panel's ⋯ menu or the [command palette](window-tour.md#the-command-palette), in Margin 0.1.5 and later. Its Open in Browser button shows the same page on this site.

If you cannot see Margin's icon in the menu bar, press ⌃⌥N, which opens Margin from any app, and see [Margin's icon is not in the menu bar](troubleshooting.md#margins-icon-is-not-in-the-menu-bar).

The first time you open Margin from the Applications folder, it turns on Launch at Login. If macOS holds the request for approval, Margin tells you to allow it in System Settings, under General and then Login Items. If you turn Launch at Login off later, in [Settings](settings.md#startup-and-the-panel) or in the status item's menu, it stays off.

## Update Margin

Run `brew upgrade` in Terminal. Homebrew installs the new version. Margin itself [never checks the network](privacy.md#when-margin-goes-online) for updates.

## Uninstall Margin

- To remove the app, run `brew uninstall --cask margin`. Homebrew quits Margin first if it is running.
- To also remove Margin's own data, run `brew uninstall --zap --cask margin`. This moves Margin's Application Support folder, its caches, its preferences and its WebKit data to the Trash.

Your notes folder stays where it is either way. Margin keeps its [snapshots and backups](safety.md#backups) in the Application Support folder, so `--zap` moves those to the Trash too. Copy them somewhere else first if you want to keep them.

## See also

- [Set up your notes folder](notes-folder.md), to choose the folder Margin reads and which files it lists
- [Open and close the panel](panel.md), to open, pin, resize and quit the panel
- [A tour of the window](window-tour.md), for the search field, the note list, the editor and the command palette
