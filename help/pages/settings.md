---
title: Settings
section: Reference
order: 2
summary: Find every Margin setting, what it does and what it starts as.
---

# Settings

Press ⌘, while Margin's window is in front, or choose Settings… from the [status item's menu](panel.md#use-the-status-items-menu), to open Settings. Switches and checkboxes show their state in neutral colors, and the control with the keys shows a brighter surface instead of a blue ring.

Settings that belong to one notes folder, such as which plugins are on and which note holds your math definitions, stay with that folder. Settings in your notes folder's `.margin` folder are listed in [Set up your notes folder](notes-folder.md#files-margin-keeps-in-the-margin-folder).

## Notes folder and files

| Setting | What it does | At first |
| --- | --- | --- |
| Notes folder | The folder Margin reads. Choose… picks another, and Show in Finder opens it. | Chosen on first run |
| Repositories | Folders of code the open workspace reads for `repo:` links and snippets. Add Repository… adds one, and Remove takes it off. See [Link to code in a repository](links.md#link-to-code-in-a-repository). | None |
| Workspaces | Every folder chosen as the notes folder. Rename… names one, and Remove takes it off the list and leaves its notes. See [Work in several folders](notes-folder.md#work-in-several-folders). | The notes folder |
| Attachments folder name | Where pasted images and imported originals go | `attachments` |
| Extra file extensions | Also lists `.mdx`, `.rmd`, `.qmd` or `.txt` files | Off |

## Startup and the panel

| Setting | What it does | At first |
| --- | --- | --- |
| Global hotkey | Opens Margin's window, or brings it to the front, from any app. Click the recorder and press a chord. | ⌃⌥N |
| Launch at login | Starts Margin when you log in | Turned on at first launch from the Applications folder |
| Check for updates once a day | Looks for a new version once a day and shows an Update to button when one is ready. Margin 0.1.6 and later | On |
| Show Margin in the Dock | Gives Margin a Dock icon, which opens the panel, and its menus in the menu bar while it is in front. Off, Margin lives in the menu bar alone. Margin 0.1.6 and later | On |

## Editor

| Setting | What it does | At first |
| --- | --- | --- |
| Default Markdown flavor | The [flavor](flavors.md#set-the-default-flavor) for notes that do not name one | All |
| Text direction | Automatic, Left to right or Right to left | Automatic |
| Theme | Standard, Sepia, or a theme in `.margin/themes/` | Standard |
| Font | System, Monospaced or Serif | |
| Size | Text size in points | 15 |
| Hide Markdown syntax | Hides marks away from the caret | On |
| Hide it on the caret's line too | [Edit Without Marks](edit-without-marks.md). Needs Hide Markdown syntax on. | Off |
| Focus Mode | Dims everything but the caret's block | Off |
| Typewriter scrolling | Keeps the caret's line in the middle | Off |
| Line height | 1.2 to 2.0 | 1.6 |
| Paragraph spacing | 0 to 1.5 text sizes | 0 |
| Maximum line width | Caps the text at 40 to 200 characters, centered | Off, then 72 |
| Show line numbers | Numbers each line in the editor | Off |
| Spell check | Checks spelling as you type | On |
| Load remote images | Shows [images from web addresses](images.md#show-images-from-the-web) | On |

See [Themes and writing comfort](appearance.md) and [Write and edit](editor.md).

## Math

| Setting | What it does | At first |
| --- | --- | --- |
| Definitions note | A note whose variables, units and rates apply in every calculation in this notes folder | None |
| Large answers as 1.5M | Shows large answers in short form | |
| Decimal places | 0 to 10, or automatic | |

See [Math in notes](calc.md).

## Export and print

| Setting | What it does | At first |
| --- | --- | --- |
| Header | Text at the top of each PDF and printed page | Empty |
| Footer | Text at the bottom of each PDF and printed page | Empty |
| Start PDFs with a cover page | Gives every PDF a cover | |
| Template | Standard, Serif, or a CSS file in `.margin/export/` | Standard |

See [Export, print and share](export.md).

## SQL

Settings holds the default SQL dialect for notes whose front matter does not name one. See [SQL schema blocks](schema-blocks.md#choose-the-dialect).

Naming conventions and column groups for SQL live in `.margin/schema.json` in your notes folder, not in Settings. To open that file, choose Open Schema Settings in the [command palette](window-tour.md#the-command-palette). Margin writes the file with the defaults first when it is missing, and uses a saved change right away.

## Shortcuts

The Shortcuts pane lists every command you can bind, by group, with a filter. Click a command's keys to record a new chord. See [Keyboard shortcuts](keyboard-shortcuts.md#change-a-shortcut).

Workspaces comes first, with a hotkey recorder for each notes folder Margin remembers. A hotkey works from any app and brings Margin's window to the front in that workspace. See [Work in several folders](notes-folder.md#work-in-several-folders).

## Menus

The Menus pane arranges two things:

- The format bar's buttons. Show or hide each, move them up and down, or click Restore Defaults. See [Format text](formatting.md#arrange-the-format-bar).
- The note menu (⋯) in the editor header. Show or hide each item, and move it up or down. Click Add Command… to add any palette command to the end of the menu, and Remove to take one you added away. Restore Defaults puts back the first menu. Move to Trash always stays last.

## AI

| Setting | What it does | At first |
| --- | --- | --- |
| AI | Off, On this Mac, or Claude | Off |
| Claude API key | Your Anthropic key, kept in the Keychain | |
| Find by meaning | Lets `?` in the search field [search by meaning](ai-across-notes.md#search-by-meaning), on this Mac | Off |

See [AI in a note](ai.md#turn-on-ai).

## Agents

The Agents pane holds the switch that lets coding agents connect, a copy button with the setup for Claude Code, Codex and any MCP client, and the last five things agents did. If Margin cannot open the connection, the pane says so. See [Connect a coding agent](agents.md).

## Databases

The Databases pane lists your database connections. Add, test, edit and remove them, and set each one's environment and whether it allows writes. See [Database connections](databases.md).

## Plugins

Settings lists the plugins in your notes folder's `.margin/plugins/`, each with a switch. Every plugin starts off. A plugin that cannot run shows why. See [Plugins, macros and hooks](plugins.md).

## See also

- [Keyboard shortcuts](keyboard-shortcuts.md), for every default key
- [Set up your notes folder](notes-folder.md), for the settings files that live in `.margin`
- [Privacy and network use](privacy.md), for where Margin keeps its own files
