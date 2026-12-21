---
title: Install Margin
section: Get started
order: 1
summary: Install Margin on macOS 26 or later, choose a folder and write your first Markdown note.
---

# Install Margin

Margin saves Markdown files in a folder you choose. You can start with an empty folder or open a folder of notes you already have. You don't need an account.

## Install with Homebrew

On **macOS 26 Tahoe or later**, paste these two lines into Terminal.

```sh
brew install --cask tayler-id/margin/margin
open -a Margin
```

The first line installs Margin in Applications and adds the [`margin` command](agents.md#use-the-margin-command) to your path. The second opens the app. If macOS asks whether to open it, click Open.

If Homebrew doesn't recognize the tap, run `brew update` and try again. If you don't use [Homebrew](https://brew.sh/), follow the steps below.

## Install from a zip

1. Open the [latest release](https://github.com/tayler-id/margin-releases/releases/latest).
2. Under Assets, download the file whose name starts with `Margin-` and ends in `.zip`. Open the zip if your browser hasn't already unpacked it.
3. Drag **Margin.app** to Applications and open it there.

Both methods install the same signed and notarized Mac app. The zip keeps the command inside the app at `/Applications/Margin.app/Contents/Helpers/margin`.

## Open Margin for the first time

1. Click **Use ~/Documents/Margin** to start in the suggested folder, or click **Choose Folder…** to [open your existing notes](notes-folder.md).
2. Type `Groceries` in the search field and press ⌘Return. Margin opens a new note.
3. Type `- [ ] Buy coffee` and press ⌘2. The [preview](preview.md) shows a checkbox beside your Markdown.
4. Press ⌘W to close the window. Margin saves as you type.
5. From any app, press Control-Option-N (⌃⌥N). Press ⌘L and search for `coffee` to find your note again.

You can also [open the window](panel.md#open-the-window) from the Dock or the menu bar. If the icon is missing, see [Troubleshooting](troubleshooting.md#margins-icon-is-not-in-the-menu-bar).

Margin turns on Launch at Login the first time you open it from Applications. To change that, open [Settings](settings.md#startup-and-the-panel) with ⌘,. When Margin starts at login, it waits in the menu bar.

## Update Margin

Choose **Check for Updates…** in Margin's menu. Margin also checks once a day by default. When the title bar offers an update, click it to read the changes and install it. You can turn off the daily check in [Settings](settings.md#startup-and-the-panel).

If you installed with Homebrew, you can also quit Margin and run these commands.

```sh
brew update
brew upgrade --cask --greedy tayler-id/margin/margin
```

## Uninstall Margin

If you installed with Homebrew, run `brew uninstall --cask margin`. If you used the zip, quit Margin and move the app to the Trash.

Your notes stay in the folder you chose. Homebrew's optional `--zap` flag also moves Margin's settings, caches, [snapshots and backups](safety.md#backups) to the Trash. Copy any history you want to keep before using it.

## See also

- [Tour the window](window-tour.md) to find the editor, note list and command palette.
- [Find and create notes](find-and-create.md) with a title, phrase or filter.
- [Keyboard shortcuts](keyboard-shortcuts.md) lists the default keys. Press ⌘/ to see your own.
- [What's new](whats-new.md) lists the changes in each version.
