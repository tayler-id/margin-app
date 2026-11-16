---
title: Plugins, macros and hooks
section: Plugins, macros and hooks
order: 1
summary: Add commands with sandboxed plugins, record a series of commands as a macro, and run commands when notes save or open.
---

# Plugins, macros and hooks

Plugins add commands, [slash menu](slash-menu.md) rows and block types written in JavaScript. Macros replay a series of commands you recorded. Hooks run a command each time a note saves or opens. All three live in your [notes folder's](notes-folder.md#files-margin-keeps-in-the-margin-folder) `.margin` folder.

## Add a plugin

1. Put the plugin's folder in `.margin/plugins/` in your notes folder, such as `.margin/plugins/word-tools/`.
2. Press ⌘, and find Plugins in [Settings](settings.md#plugins). The plugin is listed there.
3. Turn the plugin on.

Every plugin is off until you turn it on. Margin keeps which plugins are on in its own Application Support folder, for each notes folder, and never in the notes folder itself. So a notes folder copied from someone else runs nothing until you turn its plugins on.

A plugin's folder holds a `manifest.json` that names its version, its main JavaScript file, and the commands, slash rows and block languages it adds. A plugin's folder name uses lowercase letters, digits and hyphens.

## Use a plugin

- A plugin's commands appear in the [palette](window-tour.md#the-command-palette) under Plugins, each with the plugin's name after it, such as "Title Case (word-tools)". A command sends the selection, or the whole note when nothing is selected, and its answer replaces what it was sent.
- A plugin's slash rows appear in the slash menu under Plugins. A row sends the line before the slash, and its answer takes the slash's place.
- A plugin can draw a fenced block of its own language in the [preview](preview.md). Exports show the block as code.

Each answer is one step of undo. If the note changed before the answer came back, or the note is read-only, Margin changes nothing and says so.

## What a plugin cannot do

Margin runs each plugin in a sandbox with no network, no images and no storage. A plugin sees the note's text only when you run one of its commands, and its drawings in the preview pass through the [same safety filter](privacy.md#notes-never-run-code) as any note.

If a plugin does not answer within 2 seconds, Margin stops it and starts it again, so a plugin stuck in a loop cannot freeze the editor.

Settings lists a plugin it cannot turn on with the reason. That happens when its manifest does not read, its version is not three numbers, its main file is not a `.js` file inside its own folder, or it claims a block Margin draws itself: `mermaid`, `sql`, `math`, `calc` or `base`.

## Record a macro

1. Press ⇧⌘P and choose Record Macro.
2. Run the commands you want to record, from the palette or by their keys.
3. Press ⇧⌘P and choose Stop Recording.
4. Type a name for the macro and save it.

The macro appears in the palette under Macros. Run it to replay its commands in order, as one step of undo. If a command does nothing, the macro stops there and says which.

Margin saves each macro as `.margin/macros/<name>.json`. A name cannot be empty, hold `/` or `:`, start with a dot, start or end with a space, or run past 64 characters, and must not be in use already. Plugin commands and [AI commands](ai.md#run-an-ai-command) return before their answer arrives, so Record Macro leaves them out and says so.

## Run a command when a note saves or opens

Put a `.margin/hooks.json` file in your notes folder, naming a command for each hook by its id:

```json
{"save": "editor.formatDocument", "open": "editor.foldSection"}
```

- The save hook runs on the note before every save, as a step of undo of its own. This example [tidies the note](editor.md#tidy-a-note) each time it saves.
- The open hook runs on each note as it opens. It cannot change the note's text, so opening a note never writes it.

A hook can name a command from the palette, a plugin's command or a macro. AI commands, Record Macro, and a macro that holds a plugin's or AI command cannot be hooks. Command ids are listed in [Keyboard shortcuts](keyboard-shortcuts.md).

If a hook fails, Margin leaves the note as it was and says why, once, until the file changes.

## See also

- [Keyboard shortcuts](keyboard-shortcuts.md), for the command ids a hook or a key binding names
- [Slash menu, snippets and templates](slash-menu.md), for snippets and templates, which need no code
- [Troubleshooting](troubleshooting.md), when a plugin stops answering
